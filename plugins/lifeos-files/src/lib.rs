//! Shared LifeOS folder on Android (Workspace W8c2): a folder the user picks with the system
//! picker (`ACTION_OPEN_DOCUMENT_TREE`, Storage Access Framework). The app keeps a persisted
//! grant for it, so files there survive uninstalling the app and can be granted again after a
//! reinstall — unlike `<app data>` or app-specific external storage, which Android deletes.
//!
//! On Android every command is the Kotlin class `FilesPlugin`; paths are `/`-separated and
//! relative to the tree, `..` and empty segments are refused. Elsewhere `status` reports
//! `supported: false` and every other command fails with [`UNSUPPORTED`] — desktop apps use
//! ordinary folders through `tauri-plugin-fs`.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// Error text of every command that does nothing outside Android.
pub const UNSUPPORTED: &str = "Shared folders are only available on Android";

/// A granted tree: the `content://` URI and a readable name (`Documents/LifeOS`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tree {
    pub uri: String,
    pub name: String,
}

/// `status`: whether the platform has shared trees and which ones this app may use now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Status {
    pub supported: bool,
    pub trees: Vec<Tree>,
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-files");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        desktop::status,
        desktop::pick,
        desktop::release,
        desktop::list,
        desktop::read,
        desktop::write,
        desktop::rename,
        desktop::remove,
        desktop::mkdir,
        desktop::stat,
    ]);
    builder
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            mobile::init(_app, _api)?;
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::{Status, Tree};

    #[test]
    fn status_shape() {
        let s = Status {
            supported: true,
            trees: vec![Tree {
                uri: "content://x/tree/primary%3ADocuments%2FLifeOS".into(),
                name: "Documents/LifeOS".into(),
            }],
        };
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({
                "supported": true,
                "trees": [{ "uri": "content://x/tree/primary%3ADocuments%2FLifeOS", "name": "Documents/LifeOS" }]
            })
        );
    }
}
