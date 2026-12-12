//! Тека `Inbox/`, обрана в налаштуваннях: дозволяє її в scope `tauri-plugin-fs` і asset-протоколу
//! на час роботи застосунку (статичний scope у capabilities — лише `Documents/ShareArchive/**`).

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

/// Чи можна віддати застосунку всю теку: існує, це тека і не корінь диска чи домашня тека.
pub(crate) fn check(path: &Path, home: Option<&Path>) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("The folder must be an absolute path".into());
    }
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    if !real.is_dir() {
        return Err("Not a folder".into());
    }
    if real.parent().is_none() {
        return Err("A whole drive cannot be used".into());
    }
    if let Some(home) = home.and_then(|h| h.canonicalize().ok()) {
        if real == home {
            return Err("The home folder cannot be used".into());
        }
    }
    Ok(real)
}

/// Дозволяє теку архіву (читання, запис, мініатюри). Повертає канонічний шлях.
#[tauri::command]
pub fn allow_inbox(app: AppHandle, path: String) -> Result<String, String> {
    let home = app.path().home_dir().ok();
    let real = check(Path::new(&path), home.as_deref())?;
    app.fs_scope()
        .allow_directory(&real, true)
        .map_err(|e| e.to_string())?;
    app.asset_protocol_scope()
        .allow_directory(&real, true)
        .map_err(|e| e.to_string())?;
    // Zip-копії (backup.rs) працюють лише з поточною текою архіву.
    app.state::<crate::backup::Allowed>()
        .set_inbox(real.clone());
    Ok(real.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::check;
    use std::path::Path;

    #[test]
    fn refuses_roots_home_and_relative_paths() {
        let tmp = std::env::temp_dir();
        assert!(check(&tmp, None).is_ok());
        assert!(check(Path::new("relative/Inbox"), None).is_err());
        assert!(check(Path::new("/"), None).is_err());
        assert!(check(&tmp, Some(&tmp)).is_err());
        assert!(check(&tmp.join("no-such-folder-lifeos"), None).is_err());
    }
}
