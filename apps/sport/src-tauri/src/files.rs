//! Збереження файлів (S10): системний діалог «Зберегти як» і запис лише того файлу, який обрав
//! користувач — шаблон для ШІ (`.md`) або план (`.json`). Діалог і файл — з Rust (плагіни dialog і
//! fs без дозволів у capabilities), тож фронтенд не може писати довільні шляхи: лише передати
//! вміст і запропоновану назву. На Android обраний файл — content:// URI (SAF), його відкриває
//! plugin-fs. Копія `apps/finance/src-tauri/src/files.rs` без імпорту: відкриття файлу відповіді
//! ШІ — звичайний `<input type=file>` у WebView.

use std::io::Write;

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

/// Більший текст — не шаблон і не план (команда імпорту приймає до 200 000 символів).
const MAX_EXPORT_BYTES: usize = 4 * 1024 * 1024;

/// Тип файлу: фільтр діалогу й розширення.
fn filter(kind: &str) -> Result<(&'static str, &'static str), String> {
    match kind {
        "md" => Ok(("Markdown", "md")),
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
        out = "sport".into();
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
    if contents.len() > MAX_EXPORT_BYTES {
        return Err("the file is too large".into());
    }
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

/// Зберегти текст у файл, обраний користувачем. `None` — діалог скасовано. Діалог блокує потік —
/// не головний.
#[tauri::command]
pub async fn export_save<R: Runtime>(
    app: AppHandle<R>,
    file_name: String,
    kind: String,
    contents: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || save(&app, &file_name, &kind, &contents))
        .await
        .map_err(|_| "file dialog: task failed".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_sanitized() {
        assert_eq!(
            safe_name("sport-plan-template", "md"),
            "sport-plan-template.md"
        );
        assert_eq!(safe_name("../../etc/passwd", "json"), "_.._etc_passwd.json");
        assert_eq!(safe_name("", "md"), "sport.md");
        assert_eq!(safe_name("план.json", "json"), "____.json");
        assert_eq!(safe_name("a.json", "json"), "a.json");
    }

    #[test]
    fn only_known_kinds() {
        assert!(filter("md").is_ok());
        assert!(filter("json").is_ok());
        assert!(filter("exe").is_err());
    }
}
