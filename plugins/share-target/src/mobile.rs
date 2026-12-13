//! Android: registers the Kotlin class; it answers every command and emits `share-received`.

use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Manager, Runtime,
};

const PLUGIN_IDENTIFIER: &str = "app.tauri.sharetarget";

/// Keeps the handle of the native plugin in the app state for the app's lifetime.
pub struct ShareTarget<R: Runtime>(#[allow(dead_code)] PluginHandle<R>);

pub fn init<R: Runtime>(
    app: &AppHandle<R>,
    api: PluginApi<R, ()>,
) -> Result<(), Box<dyn std::error::Error>> {
    let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "ShareTargetPlugin")?;
    app.manage(ShareTarget(handle));
    Ok(())
}
