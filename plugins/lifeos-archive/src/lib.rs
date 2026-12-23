//! What Archive has saved lately (Workspace, "Today" → "From other apps"). Read-only.
//!
//! On Android the vault is in Archive's own folder, which other apps cannot open, so the Kotlin
//! class `ArchivePlugin` asks Archive's `RecentItemsProvider`. On desktop the folder is read here.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// The newest item: `item.json` as it is and the beginning of `raw.txt`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Last {
    pub json: String,
    pub text: String,
}

/// `recent`: `available: false` — no Archive on this device, or it does not answer.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Recent {
    pub available: bool,
    /// When items were saved (ms UTC), newest first.
    pub times: Vec<i64>,
    pub last: Option<Last>,
}

/// Registers the plugin. On Android the command goes to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-archive");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![desktop::recent]);
    builder
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            mobile::init(_app, _api)?;
            Ok(())
        })
        .build()
}
