//! Today's plan over distracting apps (Workspace W8k): self-control on the owner's own phone.
//! While a planned task is on (or its timer runs), opening an app the owner chose shows a native
//! window with the plan over it. Off by default; needs «Usage access» and «Display over other
//! apps», which the owner allows in system settings and can take back at any time.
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

/// `status` where the window does not exist. On Android Kotlin also reports the current task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Status {
    pub supported: bool,
    /// «Usage access» is allowed.
    pub usage: bool,
    /// «Display over other apps» is allowed.
    pub overlay: bool,
    /// Alarms may ring on time: the service starts together with the task.
    pub exact: bool,
    /// The service runs (only while a task is on).
    pub running: bool,
    /// The task it runs for; always `None` here.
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
