//! App blocking for the time of a task (Workspace W8k): self-control on the owner's own phone.
//! While a planned task is on (or its timer runs), opening an app the owner chose shows a native
//! screen with the task instead. Off by default; the owner turns the accessibility service on in
//! system settings and can turn it off at any time.
//!
//! The Kotlin side (`android/`) works without the WebView. It reads the current task from the state
//! of `lifeos-notify` (`ShadeState`), so the app must include that plugin too. On Android every
//! command is the Kotlin class `FocusPlugin`; elsewhere `status` reports `supported: false`.

use serde::Serialize;
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// `status` where blocking does not exist. On Android Kotlin also reports the current task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Status {
    pub supported: bool,
    /// The accessibility service is turned on in system settings.
    pub enabled: bool,
    /// The system has started the service.
    pub running: bool,
    /// What blocks now; always `None` here.
    pub active: Option<()>,
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-focus");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        desktop::status,
        desktop::configure,
        desktop::apps,
        desktop::open_settings,
        desktop::stats,
    ]);
    builder
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            mobile::init(_app, _api)?;
            Ok(())
        })
        .build()
}
