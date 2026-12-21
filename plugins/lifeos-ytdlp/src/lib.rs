//! yt-dlp for LifeOS apps, one JS API on every platform (`plugin:lifeos-ytdlp|…`).
//!
//! Android: the Kotlin class `YtdlpPlugin` runs youtubedl-android (bundled Python, yt-dlp, ffmpeg)
//! in a `dataSync` foreground service. Desktop: `yt-dlp` and `ffmpeg` found in `PATH` or picked by
//! the owner, started with an argument array, never through a shell.
//!
//! Which options to pass is decided in TS (`modules/inbox/src/pipeline/ytdlp.ts`); the native side
//! accepts only an allow-listed set of them, http(s) links or files of the archive, and writes only
//! into `<Inbox>/.cache/staging/<name>`. Errors are `{code, message}` with the codes of [`ErrorCode`].

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{
    plugin::{Builder, TauriPlugin},
    AppHandle, Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;
#[cfg(desktop)]
mod process;
#[cfg(desktop)]
mod validate;

/// `status`: what will be run. Paths are `null` when a program is missing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// `android`, `windows`, `macos`, `linux`.
    pub os: String,
    pub yt_dlp: Option<String>,
    pub ffmpeg: Option<String>,
    /// Picked by the owner rather than found in `PATH`.
    pub custom_yt_dlp: bool,
    pub custom_ffmpeg: bool,
}

/// Why a run ended without a result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ErrorCode {
    /// yt-dlp failed; the message is its stderr.
    Ytdlp,
    Canceled,
    /// Silent for too long, or running for too long.
    Timeout,
    /// yt-dlp or ffmpeg is not installed.
    Missing,
    /// yt-dlp could not be started.
    Init,
    /// The request was refused (link, folder or option).
    Invalid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Error {
    pub code: ErrorCode,
    pub message: String,
}

impl Error {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

/// The archive folder in use; downloads go only into its `.cache/staging`. Mobile derives it itself.
pub fn set_inbox<R: Runtime>(app: &AppHandle<R>, inbox: PathBuf) {
    #[cfg(desktop)]
    desktop::set_inbox(app, inbox);
    #[cfg(mobile)]
    let _ = (app, inbox);
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-ytdlp");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin.
    #[cfg(desktop)]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            desktop::status,
            desktop::version,
            desktop::update,
            desktop::run,
            desktop::cancel,
            desktop::is_metered,
            desktop::pick,
            desktop::reset_path,
            desktop::configure,
            desktop::request_permission,
        ])
        .on_event(|app, event| {
            if let tauri::RunEvent::Exit = event {
                desktop::stop_all(app);
            }
        });
    builder
        .setup(|app, _api| {
            #[cfg(desktop)]
            desktop::init(app)?;
            #[cfg(target_os = "android")]
            mobile::init(app, _api)?;
            #[cfg(target_os = "ios")]
            let _ = app;
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::{Error, ErrorCode, Status};

    #[test]
    fn json_shapes() {
        let s = Status {
            os: "linux".into(),
            yt_dlp: Some("/usr/bin/yt-dlp".into()),
            ffmpeg: None,
            custom_yt_dlp: false,
            custom_ffmpeg: false,
        };
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({
                "os": "linux", "ytDlp": "/usr/bin/yt-dlp", "ffmpeg": null,
                "customYtDlp": false, "customFfmpeg": false
            })
        );
        assert_eq!(
            serde_json::to_value(Error::new(ErrorCode::Ytdlp, "x")).unwrap(),
            serde_json::json!({ "code": "ytdlp", "message": "x" })
        );
    }
}
