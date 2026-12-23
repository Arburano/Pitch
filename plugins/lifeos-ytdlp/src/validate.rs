//! What the WebView may ask for: an http(s) link or a file of the archive, a staging folder inside
//! the archive, and the options that `ytdlp.ts` builds. Nothing here can name a program, a config
//! file, an output path or a command to execute.

use std::path::{Path, PathBuf};
use tauri::Url;

/// Options without a value.
const FLAGS: &[&str] = &[
    "--no-playlist",
    "--no-mtime",
    "--newline",
    "--no-colors",
    "--ignore-config",
    "--ignore-errors",
    "--write-info-json",
    "--write-thumbnail",
    "--write-subs",
    "--write-auto-subs",
    "--skip-download",
    "-x",
];

/// Options whose value is a plain word: formats, languages, numbers.
const WORDS: &[&str] = &[
    "--socket-timeout",
    "--retries",
    "--convert-thumbnails",
    "--sub-langs",
    "--sub-format",
    "--convert-subs",
    "-f",
    "-S",
    "--merge-output-format",
    "--max-filesize",
    "--audio-format",
];

const OUTPUTS: &[&str] = &[
    "media.%(ext)s",
    "thumbnail:thumb.%(ext)s",
    "subtitle:subs.%(ext)s",
    "audio.%(ext)s",
];

const POSTPROCESSOR: &str = "ExtractAudio:-ac 1 -ar 16000 -b:a 32k";

fn is_word(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 200
        && v.chars()
            .all(|c| c.is_ascii_alphanumeric() || "+*/.,:-_".contains(c))
}

/// Refuses every option that is not on the list. `--ignore-config` is required: the owner's own
/// yt-dlp config may move files or run commands.
pub fn args(args: &[String]) -> Result<(), String> {
    let mut it = args.iter().map(String::as_str);
    while let Some(a) = it.next() {
        if FLAGS.contains(&a) {
            continue;
        }
        let ok = match (a, it.next()) {
            ("-o", Some(v)) => OUTPUTS.contains(&v),
            ("--postprocessor-args", Some(v)) => v == POSTPROCESSOR,
            (o, Some(v)) => WORDS.contains(&o) && is_word(v),
            (_, None) => false,
        };
        if !ok {
            return Err(format!("yt-dlp option not allowed: {a}"));
        }
    }
    if !args.iter().any(|a| a == "--ignore-config") {
        return Err("--ignore-config is required".into());
    }
    Ok(())
}

/// Only http(s) links to other machines.
pub fn url(raw: &str) -> Result<String, String> {
    let url = Url::parse(raw).map_err(|_| "Not a link".to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only http and https links can be downloaded".into());
    }
    let local = match url.host_str() {
        None => true,
        Some(h) => {
            let h = h.trim_matches(['[', ']']);
            h == "localhost"
                || h.ends_with(".localhost")
                || h.parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback() || ip.is_unspecified())
        }
    };
    if local {
        return Err("Local addresses cannot be downloaded".into());
    }
    Ok(url.into())
}

/// `/`-separated paths from JS → the platform's own form.
fn native(path: &str) -> PathBuf {
    if cfg!(windows) {
        PathBuf::from(path.replace('/', "\\"))
    } else {
        PathBuf::from(path)
    }
}

/// `\\?\C:\x` → `C:\x`: Python and ffmpeg do not take verbatim paths everywhere.
pub fn plain(path: &Path) -> PathBuf {
    match path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// `<root>/.cache/staging/<name>` of one of the archive folders; returns it with its root.
pub fn staging(roots: &[PathBuf], dir: &str) -> Result<(PathBuf, PathBuf), String> {
    let real = native(dir)
        .canonicalize()
        .map_err(|e| format!("Download folder: {e}"))?;
    let parent = real.parent();
    roots
        .iter()
        .filter_map(|r| r.canonicalize().ok())
        .find(|r| parent == Some(r.join(".cache").join("staging").as_path()))
        .filter(|_| real.is_dir())
        .map(|root| (real.clone(), root))
        .ok_or_else(|| "The download folder is outside the archive".into())
}

/// A saved file of the archive as a `file://` URL.
pub fn local_file(root: &Path, file: &str) -> Result<String, String> {
    let real = native(file).canonicalize().map_err(|e| e.to_string())?;
    if !real.is_file() || !real.starts_with(root.join("items")) {
        return Err("The file is outside the archive".into());
    }
    Url::from_file_path(plain(&real))
        .map(String::from)
        .map_err(|()| "The file path is not usable".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn only_listed_options() {
        assert!(args(&v(&[
            "--ignore-config",
            "-o",
            "media.%(ext)s",
            "-S",
            "+size,+br",
            "--sub-langs",
            "uk.*,en.*,ru.*,-live_chat",
            "--postprocessor-args",
            POSTPROCESSOR,
        ]))
        .is_ok());
        for bad in [
            &["--ignore-config", "--exec", "rm"][..],
            &["--ignore-config", "--config-locations", "/tmp/x"],
            &["--ignore-config", "-o", "/tmp/x.%(ext)s"],
            &["--ignore-config", "-o", "../x"],
            &["--ignore-config", "--postprocessor-args", "-i /etc/passwd"],
            &["--ignore-config", "--ffmpeg-location", "/tmp/x"],
            &["--ignore-config", "-f", "a b"],
            &["--ignore-config", "-f"],
            &["--ignore-config", "https://example.com/"],
            &["--newline"],
        ] {
            assert!(args(&v(bad)).is_err(), "{bad:?}");
        }
    }

    /// The options TS really builds pass: read from its source, so the two lists cannot drift.
    #[test]
    fn accepts_every_option_of_the_ts_side() {
        let ts = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../modules/inbox/src/pipeline/ytdlp.ts"
        ))
        .unwrap();
        let mut seen = 0;
        for quoted in ts.split('"').skip(1).step_by(2) {
            let option = quoted.starts_with("--") || matches!(quoted, "-o" | "-f" | "-S" | "-x");
            if option {
                let known = FLAGS.contains(&quoted)
                    || WORDS.contains(&quoted)
                    || matches!(quoted, "-o" | "--postprocessor-args");
                assert!(known, "{quoted} is not on the native list");
                seen += 1;
            }
            if quoted.ends_with("%(ext)s") {
                assert!(OUTPUTS.contains(&quoted), "{quoted}");
            }
        }
        assert!(seen > 20, "only {seen} options found in ytdlp.ts");
        assert!(ts.contains(POSTPROCESSOR));
    }

    #[test]
    fn only_http_links() {
        assert!(url("https://youtu.be/abc").is_ok());
        for bad in [
            "file:///etc/passwd",
            "ftp://example.com/a",
            "javascript:alert(1)",
            "--exec",
            "http://localhost:8000/",
            "http://127.0.0.1/",
            "http://[::1]/",
            "",
        ] {
            assert!(url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn folders_and_files_stay_in_the_archive() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap().join("Inbox");
        let staging_dir = root.join(".cache/staging/ID");
        let media = root.join("items/2026/12/ID/media");
        std::fs::create_dir_all(&staging_dir).unwrap();
        std::fs::create_dir_all(&media).unwrap();
        std::fs::write(media.join("відео 1.mp4"), "x").unwrap();
        std::fs::write(tmp.path().join("secret"), "x").unwrap();
        let roots = [root.clone()];
        let ok = staging(&roots, staging_dir.to_str().unwrap()).unwrap();
        assert_eq!(ok, (staging_dir.clone(), root.clone()));
        for bad in [
            root.clone(),
            root.join(".cache/staging"),
            root.join("items"),
            staging_dir.join("../../../items"),
            tmp.path().to_path_buf(),
        ] {
            assert!(staging(&roots, bad.to_str().unwrap()).is_err(), "{bad:?}");
        }
        assert!(staging(&[], staging_dir.to_str().unwrap()).is_err());

        let file = local_file(&root, media.join("відео 1.mp4").to_str().unwrap()).unwrap();
        assert!(
            file.starts_with("file:///") && file.ends_with("%201.mp4"),
            "{file}"
        );
        let secret = tmp.path().join("secret");
        assert!(local_file(&root, secret.to_str().unwrap()).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&secret, media.join("link.mp4")).unwrap();
            assert!(local_file(&root, media.join("link.mp4").to_str().unwrap()).is_err());
        }
    }

    #[test]
    fn verbatim_prefix_is_removed() {
        assert_eq!(plain(Path::new(r"\\?\C:\a")), PathBuf::from(r"C:\a"));
        assert_eq!(plain(Path::new("/a/b")), PathBuf::from("/a/b"));
    }
}
