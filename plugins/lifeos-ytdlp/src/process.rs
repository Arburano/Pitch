//! One child process: output, progress, cancel, watchdog. No Tauri here.

use crate::{Error, ErrorCode};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// yt-dlp prints a line at least every few seconds while it works; a silent run is stuck (a hung
/// connection) and would block the queue forever. Same limits as the Flutter version.
pub const IDLE: Duration = Duration::from_secs(4 * 60);
pub const TOTAL: Duration = Duration::from_secs(45 * 60);
const POLL: Duration = Duration::from_millis(100);
/// Time to clean up after SIGTERM before SIGKILL.
const GRACE: Duration = Duration::from_secs(3);
/// Bytes of stdout / stderr kept for the result.
const TAIL: usize = 4000;

/// A running job: how to stop it from another thread.
#[derive(Default)]
pub struct Job {
    canceled: AtomicBool,
    pid: AtomicU32,
}

impl Job {
    pub fn cancel(&self) {
        self.canceled.store(true, Ordering::SeqCst);
    }

    /// Stops the process now, without waiting for the thread that owns it (app exit).
    pub fn stop_now(&self) {
        self.cancel();
        let pid = self.pid.load(Ordering::SeqCst);
        if pid != 0 {
            signal(pid, false);
        }
    }
}

/// yt-dlp starts ffmpeg, so the whole group (Unix) or tree (Windows) is stopped.
#[cfg(unix)]
fn signal(pid: u32, force: bool) {
    let sig = if force { libc::SIGKILL } else { libc::SIGTERM };
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        // SAFETY: plain syscall; the child was started as the leader of its own group.
        unsafe { libc::kill(-pid, sig) };
    }
}

#[cfg(windows)]
fn signal(pid: u32, _force: bool) {
    let mut kill = Command::new("taskkill");
    kill.args(["/PID", &pid.to_string(), "/T", "/F"]);
    prepare(&mut kill);
    // The process may have ended by itself in the meantime.
    let _ = kill.stdout(Stdio::null()).stderr(Stdio::null()).status();
}

/// Own process group on Unix, no console window on Windows.
fn prepare(cmd: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

/// `[download]  12.3% of …` → 12.3.
pub fn percent(line: &str) -> Option<f64> {
    let rest = line.trim_start().strip_prefix("[download]")?;
    let (number, _) = rest.split_once('%')?;
    let p: f64 = number.trim().parse().ok()?;
    (0.0..=100.0).contains(&p).then_some(p)
}

fn push_tail(tail: &Mutex<String>, line: &str) {
    let mut t = tail.lock().unwrap_or_else(|e| e.into_inner());
    t.push_str(line);
    if t.len() > TAIL {
        let mut cut = t.len() - TAIL;
        while !t.is_char_boundary(cut) {
            cut += 1;
        }
        t.drain(..cut);
    }
}

/// Reads `from` to the end; every line resets the idle timer.
fn reader(
    from: impl Read + Send + 'static,
    tail: Arc<Mutex<String>>,
    last: Arc<Mutex<Instant>>,
    mut on_line: impl FnMut(&str) + Send + 'static,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut from = BufReader::new(from);
        let mut buf = Vec::new();
        while matches!(from.read_until(b'\n', &mut buf), Ok(n) if n > 0) {
            let line = String::from_utf8_lossy(&buf).into_owned();
            buf.clear();
            *last.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
            on_line(&line);
            // Progress lines would push everything else out of the kept tail.
            if percent(&line).is_none() {
                push_tail(&tail, &line);
            }
        }
    })
}

fn stop(child: &mut Child) {
    let pid = child.id();
    signal(pid, false);
    let since = Instant::now();
    while since.elapsed() < GRACE {
        if matches!(child.try_wait(), Ok(Some(_))) {
            break;
        }
        thread::sleep(POLL);
    }
    // Also reaches an ffmpeg that outlived yt-dlp.
    signal(pid, true);
    let _ = child.kill();
    let _ = child.wait();
}

/// Runs `cmd` to the end and returns the last part of stdout. Blocking.
pub fn run(
    mut cmd: Command,
    job: &Job,
    idle: Duration,
    total: Duration,
    on_progress: impl Fn(f64) + Send + 'static,
) -> Result<String, Error> {
    if job.canceled.load(Ordering::SeqCst) {
        return Err(Error::new(ErrorCode::Canceled, "Canceled"));
    }
    prepare(&mut cmd);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| Error::new(ErrorCode::Init, format!("yt-dlp could not be started: {e}")))?;
    job.pid.store(child.id(), Ordering::SeqCst);

    let last = Arc::new(Mutex::new(Instant::now()));
    let (out, err) = (Arc::default(), Arc::default());
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let progress = move |line: &str| {
            if let Some(p) = percent(line) {
                on_progress(p);
            }
        };
        readers.push(reader(
            stdout,
            Arc::clone(&out),
            Arc::clone(&last),
            progress,
        ));
    }
    if let Some(stderr) = child.stderr.take() {
        readers.push(reader(stderr, Arc::clone(&err), Arc::clone(&last), |_| {}));
    }

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(e) => break Err(Error::new(ErrorCode::Init, e.to_string())),
        }
        if job.canceled.load(Ordering::SeqCst) {
            break Err(Error::new(ErrorCode::Canceled, "Canceled"));
        }
        let silent = last.lock().unwrap_or_else(|e| e.into_inner()).elapsed();
        if silent > idle || started.elapsed() > total {
            break Err(Error::new(ErrorCode::Timeout, "yt-dlp stopped responding"));
        }
        thread::sleep(POLL);
    };
    if status.is_err() {
        stop(&mut child);
    }
    job.pid.store(0, Ordering::SeqCst);
    let status = status?;

    // The pipes close with the process; a stray grandchild must not hold the result forever.
    let since = Instant::now();
    while readers.iter().any(|r| !r.is_finished()) && since.elapsed() < GRACE {
        thread::sleep(Duration::from_millis(10));
    }
    let text = |t: &Mutex<String>| t.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if status.success() {
        return Ok(text(&out));
    }
    if job.canceled.load(Ordering::SeqCst) {
        return Err(Error::new(ErrorCode::Canceled, "Canceled"));
    }
    let err = text(&err);
    let message = if err.trim().is_empty() {
        format!("yt-dlp failed ({status})")
    } else {
        err
    };
    Err(Error::new(ErrorCode::Ytdlp, message))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_percent() {
        assert_eq!(
            percent("[download]  12.3% of 90.22KiB at 1MiB/s"),
            Some(12.3)
        );
        assert_eq!(percent("[download] 100% of 90KiB in 00:00:00"), Some(100.0));
        assert_eq!(percent("[download] Destination: 50% off.mp4"), None);
        assert_eq!(percent("[Merger] 10%"), None);
    }

    #[test]
    fn tail_is_cut_on_a_character() {
        let t = Mutex::new(String::new());
        for _ in 0..3000 {
            push_tail(&t, "ї");
        }
        assert!(t.lock().unwrap().len() <= TAIL);
    }

    #[cfg(unix)]
    mod unix {
        use super::super::*;
        use std::sync::mpsc;

        fn sh(script: &str) -> Command {
            let mut c = Command::new("sh");
            c.args(["-c", script]);
            c
        }
        const LONG: Duration = Duration::from_secs(30);

        #[test]
        fn success_reports_progress_and_output() {
            let (tx, rx) = mpsc::channel();
            let out = run(
                sh("echo '[download]  5.0% of 1MiB'; echo '[download] 100% of 1MiB'; echo done"),
                &Job::default(),
                LONG,
                LONG,
                move |p| tx.send(p).unwrap(),
            )
            .unwrap();
            assert_eq!(out, "done\n");
            assert_eq!(rx.iter().collect::<Vec<_>>(), [5.0, 100.0]);
        }

        #[test]
        fn failure_carries_stderr() {
            let e = run(
                sh("echo 'ERROR: Private video' >&2; exit 1"),
                &Job::default(),
                LONG,
                LONG,
                |_| {},
            )
            .unwrap_err();
            assert_eq!(e, Error::new(ErrorCode::Ytdlp, "ERROR: Private video\n"));
        }

        #[test]
        fn a_missing_program_is_an_init_error() {
            let e = run(
                Command::new("/no/such/yt-dlp"),
                &Job::default(),
                LONG,
                LONG,
                |_| {},
            );
            assert_eq!(e.unwrap_err().code, ErrorCode::Init);
        }

        #[test]
        fn a_silent_run_times_out() {
            let e = run(
                sh("sleep 30"),
                &Job::default(),
                Duration::from_millis(300),
                LONG,
                |_| {},
            );
            assert_eq!(e.unwrap_err().code, ErrorCode::Timeout);
        }

        /// Cancel also stops the process that the child started (yt-dlp → ffmpeg).
        #[test]
        fn cancel_stops_the_whole_group() {
            let dir = tempfile::tempdir().unwrap();
            let file = dir.path().join("pid");
            let job = Arc::new(Job::default());
            let thread = {
                let (job, script) = (
                    Arc::clone(&job),
                    format!("sleep 60 & echo $! > '{}'; wait", file.display()),
                );
                thread::spawn(move || run(sh(&script), &job, LONG, LONG, |_| {}))
            };
            let pid: libc::pid_t = loop {
                let text = std::fs::read_to_string(&file).unwrap_or_default();
                if let Ok(pid) = text.trim().parse() {
                    break pid;
                }
                thread::sleep(Duration::from_millis(20));
            };
            job.cancel();
            assert_eq!(
                thread.join().unwrap().unwrap_err().code,
                ErrorCode::Canceled
            );
            let since = Instant::now();
            let gone = || {
                // A killed orphan may stay a zombie until init reaps it.
                std::fs::read_to_string(format!("/proc/{pid}/stat"))
                    .map_or(true, |s| s.contains(") Z "))
            };
            while !gone() && since.elapsed() < Duration::from_secs(5) {
                thread::sleep(Duration::from_millis(20));
            }
            assert!(gone(), "the grandchild is still running");
        }
    }
}
