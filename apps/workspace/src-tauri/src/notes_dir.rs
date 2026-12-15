//! Тека нотаток (`.md`, сумісна з Obsidian). Статичного fs-scope немає: дозволяється лише одна
//! тека на час роботи — типова (`notes_default_dir`) або обрана в налаштуваннях на ПК
//! (`notes_allow_dir`). Типова: Android — `<app data>/Notes` (приватна тека застосунку),
//! ПК — `~/Documents/LifeOS/Notes`.

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

/// Чи можна віддати застосунку всю теку: абсолютний шлях, існує, це тека, не корінь диска
/// і не сама домашня тека (як `allow_inbox` в Archive).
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

fn default_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = if cfg!(mobile) {
        app.path().app_data_dir().map_err(|e| e.to_string())?.join("Notes")
    } else {
        app.path()
            .document_dir()
            .map_err(|e| e.to_string())?
            .join("LifeOS")
            .join("Notes")
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn allow<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<String, String> {
    let home = app.path().home_dir().ok();
    let real = check(path, home.as_deref())?;
    app.fs_scope()
        .allow_directory(&real, true)
        .map_err(|e| e.to_string())?;
    Ok(real.to_string_lossy().into_owned())
}

/// Створює типову теку, дозволяє її в fs-scope і повертає канонічний шлях.
#[tauri::command]
pub fn notes_default_dir<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    let dir = default_dir(&app)?;
    allow(&app, &dir)
}

/// Дозволяє теку, обрану в налаштуваннях (ПК, діалог вибору теки). Повертає канонічний шлях.
#[tauri::command]
pub fn notes_allow_dir<R: Runtime>(app: AppHandle<R>, path: String) -> Result<String, String> {
    allow(&app, Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::check;
    use std::path::Path;

    #[test]
    fn refuses_roots_home_and_relative_paths() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(check(tmp.path(), None).is_ok());
        assert!(check(Path::new("relative/Notes"), None).is_err());
        assert!(check(Path::new("/"), None).is_err());
        assert!(check(tmp.path(), Some(tmp.path())).is_err());
        assert!(check(&tmp.path().join("missing"), None).is_err());
        let file = tmp.path().join("a.md");
        std::fs::write(&file, "x").unwrap();
        assert!(check(&file, None).is_err());
    }
}
