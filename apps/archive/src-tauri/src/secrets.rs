//! Секрети Archive (ключі Gemini, Groq, Keenable, адреса й ключ Telegram-бота).
//!
//! Зберігаються в `secrets.json` у каталозі даних застосунку, окремо від налаштувань і БД,
//! ніколи не синхронізуються й не логуються. На Android каталог даних приватний для застосунку;
//! на ПК файл отримує права 0600 (Unix). Перехід на системний keychain — див. docs/adr/0002.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Secrets {
    path: PathBuf,
    lock: Mutex<()>,
}

impl Secrets {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> BTreeMap<String, String> {
        std::fs::read(&self.path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    fn write(&self, map: &BTreeMap<String, String>) -> Result<(), String> {
        let bytes = serde_json::to_vec(map).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("tmp");
        std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))
                .map_err(|e| e.to_string())?;
        }
        std::fs::rename(&tmp, &self.path).map_err(|e| e.to_string())
    }
}

fn check_key(key: &str) -> Result<(), String> {
    if key.is_empty()
        || key.len() > 64
        || !key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
    {
        return Err("invalid secret key".into());
    }
    Ok(())
}

#[tauri::command]
pub fn secret_get(
    secrets: tauri::State<'_, Secrets>,
    key: String,
) -> Result<Option<String>, String> {
    check_key(&key)?;
    let _g = secrets.lock.lock().map_err(|e| e.to_string())?;
    Ok(secrets.read().get(&key).cloned())
}

#[tauri::command]
pub fn secret_set(
    secrets: tauri::State<'_, Secrets>,
    key: String,
    value: Option<String>,
) -> Result<(), String> {
    check_key(&key)?;
    let _g = secrets.lock.lock().map_err(|e| e.to_string())?;
    let mut map = secrets.read();
    match value {
        Some(v) => map.insert(key, v),
        None => map.remove(&key),
    };
    secrets.write(&map)
}
