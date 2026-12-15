//! Експорт і відновлення (F9): системний діалог «Зберегти як» / «Відкрити» і запис/читання лише
//! того файлу, який обрав користувач. Діалог і файл — з Rust (плагіни dialog і fs без дозволів у
//! capabilities), тож фронтенд не може писати чи читати довільні шляхи: лише передати вміст і
//! запропоновану назву. На Android обраний файл — content:// URI (SAF), його відкриває plugin-fs.

use std::io::{Read, Write};

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

/// Більший файл резервної копії — не наш (і не варто тримати його в пам'яті WebView).
const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;

/// Тип файлу: фільтр діалогу й розширення.
fn filter(kind: &str) -> Result<(&'static str, &'static str), String> {
    match kind {
        "csv" => Ok(("CSV", "csv")),
        "json" => Ok(("JSON", "json")),
        _ => Err("unsupported file kind".into()),
    }
}

/// Запропонована назва: лише латиниця, цифри, `.`, `-`, `_` (решта → `_`), до 80 символів.
fn safe_name(name: &str, ext: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    out = out.trim_start_matches('.').to_string();
    if out.is_empty() {
        out = "finance".into();
    }
    if !out.ends_with(&format!(".{ext}")) {
        out.push('.');
        out.push_str(ext);
    }
    out
}

fn save<R: Runtime>(
    app: &AppHandle<R>,
    file_name: &str,
    kind: &str,
    contents: &str,
) -> Result<Option<String>, String> {
    let (label, ext) = filter(kind)?;
    let picked = app
        .dialog()
        .file()
        .add_filter(label, &[ext])
        .set_file_name(safe_name(file_name, ext))
        .blocking_save_file();
    let Some(path) = picked else {
        return Ok(None);
    };
    let shown = path.to_string();
    let mut opts = OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    let mut file = app
        .fs()
        .open(path, opts)
        .map_err(|e| format!("could not open the file: {}", e.kind()))?;
    file.write_all(contents.as_bytes())
        .and_then(|()| file.flush())
        .map_err(|e| format!("could not write the file: {}", e.kind()))?;
    Ok(Some(shown))
}

fn open<R: Runtime>(app: &AppHandle<R>) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(path) = picked else {
        return Ok(None);
    };
    let mut opts = OpenOptions::new();
    opts.read(true);
    let file = app
        .fs()
        .open(path, opts)
        .map_err(|e| format!("could not open the file: {}", e.kind()))?;
    let mut text = String::new();
    file.take(MAX_IMPORT_BYTES + 1)
        .read_to_string(&mut text)
        .map_err(|e| format!("could not read the file: {}", e.kind()))?;
    if text.len() as u64 > MAX_IMPORT_BYTES {
        return Err("the file is too large for a finance backup".into());
    }
    Ok(Some(text))
}

/// Діалоги блокують потік — не головний.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "file dialog: task failed".to_string())?
}

/// Зберегти експорт у файл, обраний користувачем. `None` — діалог скасовано.
#[tauri::command]
pub async fn export_save<R: Runtime>(
    app: AppHandle<R>,
    file_name: String,
    kind: String,
    contents: String,
) -> Result<Option<String>, String> {
    blocking(move || save(&app, &file_name, &kind, &contents)).await
}

/// Прочитати файл резервної копії (JSON), обраний користувачем. `None` — діалог скасовано.
#[tauri::command]
pub async fn import_pick<R: Runtime>(app: AppHandle<R>) -> Result<Option<String>, String> {
    blocking(move || open(&app)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_sanitized() {
        assert_eq!(
            safe_name("finance-2026-12-15", "csv"),
            "finance-2026-12-15.csv"
        );
        assert_eq!(safe_name("../../etc/passwd", "json"), "_.._etc_passwd.json");
        assert_eq!(safe_name("", "json"), "finance.json");
        assert_eq!(safe_name("a.json", "json"), "a.json");
    }

    #[test]
    fn only_known_kinds() {
        assert!(filter("csv").is_ok());
        assert!(filter("exe").is_err());
    }
}
