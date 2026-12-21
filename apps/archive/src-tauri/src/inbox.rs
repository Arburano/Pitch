//! Тека `Inbox/`, обрана в налаштуваннях: дозволяє її в scope `tauri-plugin-fs` і asset-протоколу
//! на час роботи застосунку (статичний scope у capabilities — лише `Documents/ShareArchive/**`).

use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::io::Read;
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
    // yt-dlp (плагін lifeos-ytdlp) пише лише в `.cache/staging` цієї теки.
    tauri_plugin_lifeos_ytdlp::set_inbox(&app, real.clone());
    Ok(real.to_string_lossy().into_owned())
}

/// SHA-256 файла частинами, hex у нижньому регістрі.
fn sha256_file(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    loop {
        match file.read(&mut buf)? {
            0 => break,
            n => hasher.update(&buf[..n]),
        }
    }
    Ok(hasher.finalize().iter().fold(String::new(), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    }))
}

/// SHA-256 файла в теці архіву (`media/`, `.cache/staging/`). Інші файли JS хешує сам.
#[tauri::command]
pub async fn inbox_sha256(app: AppHandle, path: String) -> Result<String, String> {
    let real = Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
    if !app.state::<crate::backup::Allowed>().in_inbox(&real) {
        return Err("The file is outside the archive".into());
    }
    tauri::async_runtime::spawn_blocking(move || sha256_file(&real))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{check, sha256_file};
    use std::path::Path;

    #[test]
    fn hashes_a_file_in_parts() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a");
        std::fs::write(&file, "abc").unwrap();
        assert_eq!(
            sha256_file(&file).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(sha256_file(&dir.path().join("none")).is_err());
    }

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
