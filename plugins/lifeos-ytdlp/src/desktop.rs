//! Desktop: finds yt-dlp and ffmpeg, runs them, remembers the programs the owner picked.

use crate::process::{self, Job};
use crate::{validate, Error, ErrorCode, Status};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::{ipc::Channel, AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

/// Which program a path belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tool {
    YtDlp,
    Ffmpeg,
}

impl Tool {
    fn name(self) -> &'static str {
        match self {
            Tool::YtDlp => "yt-dlp",
            Tool::Ffmpeg => "ffmpeg",
        }
    }
}

/// Programs picked by the owner (`<app data>/ytdlp.json`, this device only).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Picked {
    yt_dlp: Option<PathBuf>,
    ffmpeg: Option<PathBuf>,
}

impl Picked {
    fn slot(&mut self, tool: Tool) -> &mut Option<PathBuf> {
        match tool {
            Tool::YtDlp => &mut self.yt_dlp,
            Tool::Ffmpeg => &mut self.ffmpeg,
        }
    }
}

pub struct Desktop {
    settings: PathBuf,
    picked: Mutex<Picked>,
    /// `Documents/ShareArchive/Inbox`, used until another folder is set.
    default_inbox: Option<PathBuf>,
    inbox: Mutex<Option<PathBuf>>,
    jobs: Mutex<HashMap<String, Arc<Job>>>,
    home: Option<PathBuf>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn init<R: Runtime>(app: &AppHandle<R>) -> Result<(), Box<dyn std::error::Error>> {
    let settings = app.path().app_data_dir()?.join("ytdlp.json");
    let picked = std::fs::read(&settings)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    app.manage(Desktop {
        settings,
        picked: Mutex::new(picked),
        default_inbox: app
            .path()
            .document_dir()
            .ok()
            .map(|d| d.join("ShareArchive").join("Inbox")),
        inbox: Mutex::new(None),
        jobs: Mutex::default(),
        home: app.path().home_dir().ok(),
    });
    Ok(())
}

pub fn set_inbox<R: Runtime>(app: &AppHandle<R>, inbox: PathBuf) {
    *lock(&app.state::<Desktop>().inbox) = Some(inbox);
}

pub fn stop_all<R: Runtime>(app: &AppHandle<R>) {
    if let Some(state) = app.try_state::<Desktop>() {
        for job in lock(&state.jobs).values() {
            job.stop_now();
        }
    }
}

fn is_program(path: &Path) -> bool {
    if !path.is_absolute() || !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
}

/// `PATH`, then the places package managers use: an app started from the desktop often gets a
/// shorter `PATH` than a terminal.
fn search_dirs(path: Option<OsString>, home: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = path
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(home) = home {
        dirs.push(home.join(".local/bin"));
        dirs.push(home.join(".deno/bin"));
        if cfg!(windows) {
            dirs.push(home.join(r"AppData\Local\Microsoft\WinGet\Links"));
            dirs.push(home.join(r"scoop\shims"));
        }
    }
    if cfg!(unix) {
        dirs.extend(["/usr/local/bin", "/opt/homebrew/bin"].map(PathBuf::from));
    }
    // A relative entry (`.`) could run a program from whatever folder the app was started in.
    dirs.retain(|d| d.is_absolute());
    dirs
}

fn find(tool: Tool, dirs: &[PathBuf]) -> Option<PathBuf> {
    let file = format!("{}{}", tool.name(), std::env::consts::EXE_SUFFIX);
    dirs.iter().map(|d| d.join(&file)).find(|p| is_program(p))
}

impl Desktop {
    fn dirs(&self) -> Vec<PathBuf> {
        search_dirs(std::env::var_os("PATH"), self.home.as_deref())
    }

    /// The picked program while it exists, else the one found; and whether it was picked.
    fn locate(&self, tool: Tool) -> (Option<PathBuf>, bool) {
        let picked = lock(&self.picked).slot(tool).clone();
        match picked.filter(|p| is_program(p)) {
            Some(p) => (Some(p), true),
            None => (find(tool, &self.dirs()), false),
        }
    }

    fn status(&self) -> Status {
        let (yt_dlp, custom_yt_dlp) = self.locate(Tool::YtDlp);
        let (ffmpeg, custom_ffmpeg) = self.locate(Tool::Ffmpeg);
        let text = |p: Option<PathBuf>| p.map(|p| p.to_string_lossy().into_owned());
        Status {
            os: std::env::consts::OS.into(),
            yt_dlp: text(yt_dlp),
            ffmpeg: text(ffmpeg),
            custom_yt_dlp,
            custom_ffmpeg,
        }
    }

    fn save(&self, tool: Tool, path: Option<PathBuf>) -> Result<(), String> {
        let mut picked = lock(&self.picked);
        *picked.slot(tool) = path;
        let json = serde_json::to_vec_pretty(&*picked).map_err(|e| e.to_string())?;
        if let Some(dir) = self.settings.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&self.settings, json).map_err(|e| e.to_string())
    }

    fn roots(&self) -> Vec<PathBuf> {
        match lock(&self.inbox).clone() {
            Some(p) => vec![p],
            None => self.default_inbox.iter().cloned().collect(),
        }
    }

    fn command(&self, program: &Path) -> Command {
        let mut cmd = Command::new(program);
        if let Ok(path) = std::env::join_paths(self.dirs()) {
            cmd.env("PATH", path);
        }
        // The output is read as UTF-8, also on Windows.
        cmd.env("PYTHONUTF8", "1").env("PYTHONIOENCODING", "utf-8");
        if std::env::var_os("APPIMAGE").is_some() {
            // An AppImage points these at its own libraries, which breaks the system Python.
            for key in ["LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME", "PYTHONPATH"] {
                cmd.env_remove(key);
            }
        }
        cmd
    }

    /// Checks the request and builds `yt-dlp <args> … -- <url>`.
    fn download(
        &self,
        url: Option<&str>,
        file: Option<&str>,
        dir: &str,
        args: &[String],
    ) -> Result<Command, Error> {
        let invalid = |m: String| Error::new(ErrorCode::Invalid, m);
        validate::args(args).map_err(invalid)?;
        let (dir, root) = validate::staging(&self.roots(), dir).map_err(invalid)?;
        let source = match (url, file) {
            (Some(url), None) => validate::url(url),
            (None, Some(file)) => validate::local_file(&root, file),
            _ => Err("One link or one file is expected".into()),
        }
        .map_err(invalid)?;
        let missing = |t: Tool| {
            let message = format!("{} is not installed", t.name());
            Error::new(ErrorCode::Missing, message)
        };
        let program = self
            .locate(Tool::YtDlp)
            .0
            .ok_or_else(|| missing(Tool::YtDlp))?;
        let ffmpeg = self
            .locate(Tool::Ffmpeg)
            .0
            .ok_or_else(|| missing(Tool::Ffmpeg))?;
        let dir = validate::plain(&dir);
        let mut cmd = self.command(&program);
        cmd.args(args);
        if file.is_some() {
            cmd.arg("--enable-file-urls");
        }
        cmd.arg("--ffmpeg-location").arg(ffmpeg);
        cmd.arg("-P").arg(&dir).current_dir(&dir);
        cmd.arg("--").arg(source);
        Ok(cmd)
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    percent: f64,
}

#[derive(Debug, Serialize)]
pub struct Output {
    out: String,
}

#[derive(Debug, Serialize)]
pub struct Version {
    version: String,
}

#[derive(Debug, Serialize)]
pub struct Metered {
    metered: bool,
}

#[derive(Debug, Serialize)]
pub struct Granted {
    granted: bool,
}

#[tauri::command]
pub fn status(state: State<'_, Desktop>) -> Status {
    state.status()
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::new(ErrorCode::Init, e.to_string()))?
}

#[tauri::command]
pub async fn version(state: State<'_, Desktop>) -> Result<Version, Error> {
    let program = state
        .locate(Tool::YtDlp)
        .0
        .ok_or_else(|| Error::new(ErrorCode::Missing, "yt-dlp is not installed"))?;
    let mut cmd = state.command(&program);
    cmd.args(["--ignore-config", "--version"]);
    blocking(move || {
        let limit = Duration::from_secs(30);
        process::run(cmd, &Job::default(), limit, limit, |_| {}).map(|out| Version {
            version: out.trim().into(),
        })
    })
    .await
}

/// The system's own package manager updates it.
#[tauri::command]
pub fn update() -> Result<Version, Error> {
    Err(Error::new(
        ErrorCode::Invalid,
        "Update yt-dlp the way it was installed",
    ))
}

#[tauri::command]
pub async fn run(
    state: State<'_, Desktop>,
    id: String,
    url: Option<String>,
    file: Option<String>,
    dir: String,
    args: Vec<String>,
    on_progress: Channel<Progress>,
) -> Result<Output, Error> {
    let cmd = state.download(url.as_deref(), file.as_deref(), &dir, &args)?;
    let job = Arc::new(Job::default());
    {
        let mut jobs = lock(&state.jobs);
        if jobs.contains_key(&id) {
            return Err(Error::new(ErrorCode::Invalid, "This download already runs"));
        }
        jobs.insert(id.clone(), Arc::clone(&job));
    }
    let result = blocking(move || {
        process::run(cmd, &job, process::IDLE, process::TOTAL, move |percent| {
            // The page may be gone; the download itself goes on.
            let _ = on_progress.send(Progress { percent });
        })
    })
    .await;
    lock(&state.jobs).remove(&id);
    result.map(|out| Output { out })
}

/// Stops every running download.
#[tauri::command]
pub fn cancel(state: State<'_, Desktop>) {
    for job in lock(&state.jobs).values() {
        job.cancel();
    }
}

/// Computers are treated as unmetered: there is no portable way to ask.
#[tauri::command]
pub fn is_metered() -> Metered {
    Metered { metered: false }
}

/// System dialog for the program; `null` when the owner closed it.
#[tauri::command]
pub async fn pick<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, Desktop>,
    tool: Tool,
) -> Result<Option<Status>, Error> {
    let mut dialog = app.dialog().file().set_title(tool.name());
    if cfg!(windows) {
        dialog = dialog.add_filter(tool.name(), &["exe"]);
    }
    let picked = blocking(move || Ok(dialog.blocking_pick_file())).await?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let invalid = |m: String| Error::new(ErrorCode::Invalid, m);
    let path = picked.into_path().map_err(|e| invalid(e.to_string()))?;
    check_picked(tool, &path).map_err(invalid)?;
    state.save(tool, Some(path)).map_err(invalid)?;
    Ok(Some(state.status()))
}

/// `yt-dlp`, `yt-dlp.exe`, `yt-dlp_linux`, `ffmpeg`…: guards against a slip in the dialog.
fn check_picked(tool: Tool, path: &Path) -> Result<(), String> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !name.starts_with(tool.name()) || !is_program(path) {
        return Err(format!("This file is not {}", tool.name()));
    }
    Ok(())
}

/// Back to the program found in `PATH`.
#[tauri::command]
pub fn reset_path(state: State<'_, Desktop>, tool: Tool) -> Result<Status, Error> {
    state
        .save(tool, None)
        .map_err(|m| Error::new(ErrorCode::Invalid, m))?;
    Ok(state.status())
}

/// Notification texts: Android only.
#[tauri::command]
pub fn configure() {}

/// Notifications: Android only.
#[tauri::command]
pub fn request_permission() -> Granted {
    Granted { granted: true }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn desktop(root: &Path) -> Desktop {
        Desktop {
            settings: root.join("data/ytdlp.json"),
            picked: Mutex::default(),
            default_inbox: Some(root.join("Inbox")),
            inbox: Mutex::default(),
            jobs: Mutex::default(),
            home: None,
        }
    }

    fn strings(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[cfg(unix)]
    fn program(path: &Path, script: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn relative_path_entries_are_not_searched() {
        let dirs = search_dirs(Some(".:/usr/bin:bin".into()), None);
        assert!(dirs.iter().all(|d| d.is_absolute()));
    }

    #[cfg(unix)]
    #[test]
    fn a_picked_program_wins_while_it_exists() {
        let tmp = tempfile::tempdir().unwrap();
        let d = desktop(tmp.path());
        let exe = tmp.path().join("my/yt-dlp_linux");
        program(&exe, "echo 1");
        assert!(check_picked(Tool::YtDlp, &exe).is_ok());
        assert!(check_picked(Tool::Ffmpeg, &exe).is_err());
        assert!(check_picked(Tool::YtDlp, &tmp.path().join("yt-dlp")).is_err());
        d.save(Tool::YtDlp, Some(exe.clone())).unwrap();
        assert_eq!(d.locate(Tool::YtDlp), (Some(exe.clone()), true));
        assert!(d.status().custom_yt_dlp);
        let saved: Picked = serde_json::from_slice(&std::fs::read(&d.settings).unwrap()).unwrap();
        assert_eq!(saved.yt_dlp, Some(exe.clone()));
        std::fs::remove_file(&exe).unwrap();
        assert!(!d.locate(Tool::YtDlp).1);
    }

    #[cfg(unix)]
    #[test]
    fn arguments_reach_the_program_unchanged() {
        let tmp = tempfile::tempdir().unwrap();
        let d = desktop(tmp.path());
        let staging = tmp.path().join("Inbox/.cache/staging/a b");
        std::fs::create_dir_all(&staging).unwrap();
        let exe = tmp.path().join("bin/yt-dlp");
        program(&exe, r#"for a in "$@"; do echo "<$a>"; done; pwd"#);
        let ffmpeg = tmp.path().join("bin/ffmpeg");
        program(&ffmpeg, "true");
        d.save(Tool::YtDlp, Some(exe)).unwrap();
        d.save(Tool::Ffmpeg, Some(ffmpeg.clone())).unwrap();
        let dir = staging.to_str().unwrap();
        let args = strings(&["--ignore-config", "-S", "res:720"]);
        let url = "https://example.com/?a=$(touch x);b&c='d'";
        let cmd = d.download(Some(url), None, dir, &args).unwrap();
        let limit = Duration::from_secs(10);
        let out = process::run(cmd, &Job::default(), limit, limit, |_| {}).unwrap();
        let real = staging.canonicalize().unwrap();
        let expected = [
            "--ignore-config",
            "-S",
            "res:720",
            "--ffmpeg-location",
            ffmpeg.to_str().unwrap(),
            "-P",
            real.to_str().unwrap(),
            "--",
            tauri::Url::parse(url).unwrap().as_str(),
        ]
        .map(|a| format!("<{a}>"))
        .join("\n");
        assert_eq!(out.trim(), format!("{expected}\n{}", real.display()));

        let refused =
            |url, file, args: &[&str]| d.download(url, file, dir, &strings(args)).unwrap_err().code;
        let ok = ["--ignore-config"];
        assert_eq!(
            refused(Some("file:///etc/passwd"), None, &ok),
            ErrorCode::Invalid
        );
        assert_eq!(refused(None, None, &ok), ErrorCode::Invalid);
        assert_eq!(refused(None, Some("/etc/passwd"), &ok), ErrorCode::Invalid);
        assert_eq!(
            refused(Some(url), None, &["--ignore-config", "--exec", "x"]),
            ErrorCode::Invalid
        );
    }

    /// Real yt-dlp and ffmpeg over a local file. Run by hand:
    /// `YTDLP=/path/yt-dlp FFMPEG=/path/ffmpeg cargo test -- --ignored`.
    #[cfg(unix)]
    #[test]
    #[ignore = "needs yt-dlp and ffmpeg"]
    fn extracts_audio_of_a_saved_video() {
        let tmp = tempfile::tempdir().unwrap();
        let d = desktop(tmp.path());
        let ffmpeg = PathBuf::from(std::env::var("FFMPEG").unwrap());
        let ytdlp = PathBuf::from(std::env::var("YTDLP").unwrap());
        let staging = tmp.path().join("Inbox/.cache/staging/audio-1");
        let media = tmp.path().join("Inbox/items/2026/12/1/media");
        std::fs::create_dir_all(&staging).unwrap();
        std::fs::create_dir_all(&media).unwrap();
        let video = media.join("відео 1.mp4");
        assert!(Command::new(&ffmpeg)
            .args(["-loglevel", "error", "-f", "lavfi", "-i", "sine=d=3"])
            .args(["-f", "lavfi", "-i", "testsrc=d=3", "-shortest"])
            .arg(&video)
            .status()
            .unwrap()
            .success());
        d.save(Tool::YtDlp, Some(ytdlp)).unwrap();
        d.save(Tool::Ffmpeg, Some(ffmpeg)).unwrap();
        let args = strings(&[
            "--no-playlist",
            "--newline",
            "--no-colors",
            "--ignore-config",
            "-o",
            "audio.%(ext)s",
            "-f",
            "ba/b",
            "-S",
            "+size,+br",
            "-x",
            "--audio-format",
            "mp3",
            "--postprocessor-args",
            "ExtractAudio:-ac 1 -ar 16000 -b:a 32k",
        ]);
        let cmd = d
            .download(None, video.to_str(), staging.to_str().unwrap(), &args)
            .unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        process::run(
            cmd,
            &Job::default(),
            process::IDLE,
            process::TOTAL,
            move |p| {
                let _ = tx.send(p);
            },
        )
        .unwrap();
        assert!(staging.join("audio.mp3").metadata().unwrap().len() > 1000);
        assert_eq!(rx.iter().last(), Some(100.0));
        assert!(video.exists());
    }
}
