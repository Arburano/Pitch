//! Desktop: reads the vault folder (`items/YYYY/MM/<uuidv7>/`), never writes to it.
//! Same rules as Archive's `RecentItems.kt`.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager, Runtime};

use crate::{Last, Recent};

/// `item.json` larger than this is not sent (the counts still are).
const MAX_JSON: u64 = 256 * 1024;
const MAX_TEXT_BYTES: u64 = 8 * 1024;
const MAX_TEXT_CHARS: usize = 2000;
const MAX_TIMES: usize = 5000;
/// How many newest folders are tried when `item.json` is missing or broken (a sync in progress).
const LAST_TRIES: usize = 10;

#[tauri::command(async)]
pub fn recent<R: Runtime>(app: AppHandle<R>, since_ms: i64) -> Recent {
    inbox(&app)
        .map(|dir| read(&dir, since_ms))
        .unwrap_or_default()
}

/// `inbox` of the LifeOS config (the same file as the CLI `life`), else Archive's default folder.
fn inbox<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .or_else(|| cfg!(windows).then(|| std::env::var_os("APPDATA")).flatten())
        .map(PathBuf::from)
        .or_else(|| app.path().home_dir().ok().map(|h| h.join(".config")));
    base.and_then(|b| configured(&b.join("lifeos").join("config.json")))
        .or_else(|| {
            let documents = app.path().document_dir().ok()?;
            Some(documents.join("ShareArchive").join("Inbox"))
        })
}

fn configured(config: &Path) -> Option<PathBuf> {
    let json: serde_json::Value = serde_json::from_slice(&fs::read(config).ok()?).ok()?;
    json.get("inbox")?
        .as_str()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

fn read(inbox: &Path, since_ms: i64) -> Recent {
    let items = inbox.join("items");
    if !items.is_dir() {
        // An empty vault has no `items` yet.
        return Recent {
            available: inbox.is_dir(),
            ..Recent::default()
        };
    }
    let mut times = vec![];
    let mut newest: Vec<(i64, PathBuf)> = vec![];
    'years: for year in dirs(&items, 4) {
        for month in dirs(&year, 2) {
            let mut found: Vec<(i64, PathBuf)> = entries(&month)
                .into_iter()
                .filter_map(|p| Some((created_ms(p.file_name()?.to_str()?)?, p)))
                .collect();
            found.sort_by(|a, b| b.cmp(a));
            times.extend(found.iter().map(|f| f.0).filter(|t| *t >= since_ms));
            // Folders go by the UTC month of saving, so an older one holds nothing newer.
            let done = found.last().is_some_and(|f| f.0 < since_ms);
            newest.extend(
                found
                    .into_iter()
                    .take(LAST_TRIES.saturating_sub(newest.len())),
            );
            if done && newest.len() >= LAST_TRIES {
                break 'years;
            }
        }
    }
    times.truncate(MAX_TIMES);
    Recent {
        available: true,
        times,
        last: newest.iter().find_map(|(_, dir)| last(dir)),
    }
}

fn last(dir: &Path) -> Option<Last> {
    let path = dir.join("item.json");
    if fs::metadata(&path).ok()?.len() > MAX_JSON {
        return None;
    }
    let json = fs::read_to_string(path).ok()?;
    serde_json::from_str::<serde_json::Value>(&json)
        .ok()?
        .as_object()?;
    let mut raw = vec![];
    if let Ok(f) = fs::File::open(dir.join("raw.txt")) {
        let _ = f.take(MAX_TEXT_BYTES).read_to_end(&mut raw);
    }
    let text = String::from_utf8_lossy(&raw)
        .chars()
        .take(MAX_TEXT_CHARS)
        .collect();
    Some(Last { json, text })
}

fn entries(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|d| d.flatten().map(|e| e.path()).collect())
        .unwrap_or_default()
}

/// Subfolders with a name of `len` digits (`2026`, `12`), newest first.
fn dirs(parent: &Path, len: usize) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = entries(parent)
        .into_iter()
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.len() == len && n.bytes().all(|b| b.is_ascii_digit()))
        })
        .collect();
    out.sort_by(|a, b| b.cmp(a));
    out
}

/// The time of a UUIDv7 name: its first 48 bits are ms since 1970.
fn created_ms(name: &str) -> Option<i64> {
    let b = name.as_bytes();
    if b.len() != 36 || b[8] != b'-' || b[13] != b'-' || b[14] != b'7' || !name.is_ascii() {
        return None;
    }
    i64::from_str_radix(&format!("{}{}", &name[..8], &name[9..13]), 16).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 86_400_000;
    /// 2026-12-22T10:00:00Z.
    const NOW: i64 = 1_797_933_600_000;

    struct Tmp(PathBuf);
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn vault(name: &str) -> Tmp {
        let dir =
            std::env::temp_dir().join(format!("lifeos-archive-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Tmp(dir)
    }

    fn item(root: &Path, month: &str, ms: i64, json: Option<&str>, text: &str) {
        let h = format!("{ms:012x}");
        let dir = root.join(format!(
            "items/{month}/{}-{}-7000-8000-000000000000",
            &h[..8],
            &h[8..]
        ));
        fs::create_dir_all(&dir).unwrap();
        if let Some(j) = json {
            fs::write(dir.join("item.json"), j).unwrap();
        }
        fs::write(dir.join("raw.txt"), text).unwrap();
    }

    #[test]
    fn no_folder_is_unavailable_and_an_empty_one_is_not() {
        let v = vault("empty");
        assert!(!read(&v.0.join("missing"), 0).available);
        assert_eq!(
            read(&v.0, 0),
            Recent {
                available: true,
                ..Recent::default()
            }
        );
    }

    #[test]
    fn times_since_and_the_newest_item() {
        let v = vault("times");
        item(&v.0, "2026/12", NOW - DAY, Some(r#"{"id":"b"}"#), "друга");
        item(
            &v.0,
            "2026/12",
            NOW,
            Some(r#"{"id":"c"}"#),
            &"ї".repeat(5000),
        );
        item(&v.0, "2026/11", NOW - 30 * DAY, Some(r#"{"id":"a"}"#), "");
        fs::create_dir_all(v.0.join("items/2026/12/.sync")).unwrap();
        let r = read(&v.0, NOW - 7 * DAY);
        assert_eq!(r.times, [NOW, NOW - DAY]);
        let last = r.last.unwrap();
        assert_eq!(last.json, r#"{"id":"c"}"#);
        assert_eq!(last.text, "ї".repeat(2000));
    }

    #[test]
    fn an_old_archive_still_has_a_newest_item() {
        let v = vault("old");
        item(&v.0, "2025/03", NOW - 600 * DAY, Some("{}"), "давнє");
        let r = read(&v.0, NOW - 7 * DAY);
        assert!(r.times.is_empty());
        assert_eq!(r.last.unwrap().text, "давнє");
    }

    #[test]
    fn a_half_synced_item_is_skipped_as_the_newest() {
        let v = vault("half");
        item(&v.0, "2026/12", NOW, None, "");
        item(&v.0, "2026/12", NOW - 1, Some("{\"id\":"), "");
        item(&v.0, "2026/12", NOW - 2, Some(r#"{"id":"ok"}"#), "");
        let r = read(&v.0, NOW - DAY);
        assert_eq!(r.times.len(), 3);
        assert_eq!(r.last.unwrap().json, r#"{"id":"ok"}"#);
    }

    #[test]
    fn config_names_the_folder() {
        let v = vault("config");
        let file = v.0.join("config.json");
        assert_eq!(configured(&file), None);
        fs::write(&file, r#"{"inbox":"/sync/Inbox"}"#).unwrap();
        assert_eq!(configured(&file), Some(PathBuf::from("/sync/Inbox")));
    }
}
