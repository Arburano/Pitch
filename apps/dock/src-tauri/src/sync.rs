//! Спільна тека (Syncthing) між пристроями: кожен пише свій `<пристрій>.aidock.jsonl` і читає чужі.
//! Сервера немає. Записи архіву з тем «лише на пристрої» сюди не потрапляють.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

use crate::{agent, files};

pub const SUFFIX: &str = ".aidock.jsonl";
const MAX_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Serialize, Deserialize, Default)]
pub struct Settings {
    pub folder: Option<PathBuf>,
    pub device: String,
}

#[derive(Deserialize)]
pub struct Entry {
    pub path: String,
    pub data: Map<String, Value>,
}

fn config(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("sync.json"))
}

pub fn settings(app: &AppHandle) -> Settings {
    let mut settings: Settings = config(app)
        .ok()
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    if settings.device.is_empty() {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default();
        settings.device = format!("{:x}-{:x}", now.as_nanos(), std::process::id());
        let _ = save(app, &settings);
    }
    settings
}

pub fn save(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let json = serde_json::to_vec(settings).map_err(|e| e.to_string())?;
    fs::write(config(app)?, json).map_err(|e| e.to_string())
}

/// Шлях усередині вибраної теки разом з її назвою: повний шлях пристрою назовні не йде.
fn relative(roots: &[PathBuf], path: &Path) -> Option<String> {
    let root = roots.iter().find(|r| path.starts_with(r))?;
    let rest = path.strip_prefix(root.parent()?).ok()?;
    Some(rest.to_str()?.replace('\\', "/"))
}

/// Пише свій файл; переписує, лише коли вміст змінився, щоб Syncthing не ганяв зайвого.
pub fn write(
    folder: &Path,
    device: &str,
    kind: &str,
    roots: &[PathBuf],
    mut entries: Vec<Entry>,
) -> Result<(), String> {
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    let mut out = serde_json::json!({ "v": 1, "device": kind }).to_string();
    out.push('\n');
    for Entry { path, mut data } in entries {
        let Ok(local) = files::inside(roots, &path) else {
            continue;
        };
        if !local
            .canonicalize()
            .is_ok_and(|real| agent::shareable(&real))
        {
            continue;
        }
        let Some(rel) = relative(roots, &local) else {
            continue;
        };
        data.insert("path".into(), Value::String(rel));
        out.push_str(&Value::Object(data).to_string());
        out.push('\n');
    }
    let target = folder.join(format!("{device}{SUFFIX}"));
    if fs::read(&target).is_ok_and(|old| old == out.as_bytes()) {
        return Ok(());
    }
    // Прихований тимчасовий файл: сканер його не бачить.
    let part = folder.join(format!(".{device}.tmp"));
    fs::write(&part, out).map_err(|e| e.to_string())?;
    fs::rename(part, target).map_err(|e| e.to_string())
}

/// Файли інших пристроїв.
pub fn read(folder: &Path, device: &str) -> Result<Vec<String>, String> {
    let own = format!("{device}{SUFFIX}");
    Ok(fs::read_dir(folder)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            name.ends_with(SUFFIX) && !name.starts_with('.') && name != own.as_str()
        })
        .filter(|e| {
            e.metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= MAX_BYTES)
        })
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &Path) -> Entry {
        Entry {
            path: path.to_string_lossy().into_owned(),
            data: Map::new(),
        }
    }

    fn put(path: &Path, body: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }

    #[test]
    fn writes_relative_paths_without_private_records_and_reads_others() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Inbox");
        let shared = dir.path().join("shared");
        fs::create_dir_all(&shared).unwrap();
        put(
            &root.join("projects/a.json"),
            r#"{"id":"p","localOnly":true}"#,
        );
        put(&root.join("items/1/item.json"), r#"{"projectIds":[]}"#);
        put(&root.join("items/1/raw.txt"), "x");
        put(&root.join("items/2/item.json"), r#"{"projectIds":["p"]}"#);
        put(&root.join("items/2/raw.txt"), "x");

        let entries = vec![
            entry(&root.join("items/1/raw.txt")),
            entry(&root.join("items/2/raw.txt")),
        ];
        write(&shared, "me", "computer", &[root], entries).unwrap();
        let mine = fs::read_to_string(shared.join("me.aidock.jsonl")).unwrap();
        assert!(mine.contains(r#""path":"Inbox/items/1/raw.txt""#));
        assert!(!mine.contains("items/2"));
        assert!(!mine.contains(&*dir.path().to_string_lossy()));

        assert!(read(&shared, "me").unwrap().is_empty());
        assert_eq!(read(&shared, "other").unwrap(), [mine]);
    }
}
