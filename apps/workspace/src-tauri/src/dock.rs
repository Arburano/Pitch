//! Пошук у файлах комп'ютера через AI Dock: запит і відповідь — файли в `<config>/lifeos/dock/`.
//! Що віддати, вирішує AI Dock (apps/dock/src-tauri/src/agent.rs); тут лише передача.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// AI Dock оновлює позначку кожні дві секунди.
const ALIVE: Duration = Duration::from_secs(10);
/// Модель могла ще не завантажитись або саме рахувати довге відео.
const WAIT: Duration = Duration::from_secs(90);
const MAX_BYTES: u64 = 1024 * 1024;

#[derive(Serialize, Deserialize)]
pub struct Query {
    query: String,
    kinds: Vec<String>,
    limit: u32,
}

fn request_id() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!(
        "{}-{}-{}",
        now.as_nanos(),
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

fn running(dir: &Path) -> bool {
    dir.join("alive")
        .metadata()
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age < ALIVE)
}

fn exchange(dir: &Path, query: &Query, wait: Duration) -> Result<Value, String> {
    if !running(dir) {
        return Err("AI Dock is not running on this computer: open it and try again".into());
    }
    let id = request_id();
    let requests = dir.join("requests");
    fs::create_dir_all(&requests).map_err(|e| e.to_string())?;
    let body = serde_json::json!({
        "id": id,
        "query": query.query,
        "kinds": query.kinds,
        "limit": query.limit,
    });
    let part = requests.join(format!("{id}.tmp"));
    let request = requests.join(format!("{id}.json"));
    fs::write(&part, body.to_string()).map_err(|e| e.to_string())?;
    fs::rename(&part, &request).map_err(|e| e.to_string())?;

    let response = dir.join("responses").join(format!("{id}.json"));
    let started = Instant::now();
    while started.elapsed() < wait {
        if let Ok(meta) = response.metadata() {
            let read = if meta.len() > MAX_BYTES {
                Err("AI Dock reply is too large".into())
            } else {
                fs::read(&response).map_err(|e| e.to_string())
            };
            let _ = fs::remove_file(&response);
            return serde_json::from_slice(&read?).map_err(|e| e.to_string());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let _ = fs::remove_file(request);
    Err("AI Dock did not answer in time".into())
}

#[tauri::command]
pub async fn dock_search(app: AppHandle, query: Query) -> Result<Value, String> {
    let dir = app.path().config_dir().map_err(|e| e.to_string())?;
    let dir = dir.join("lifeos").join("dock");
    tauri::async_runtime::spawn_blocking(move || exchange(&dir, &query, WAIT))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query() -> Query {
        Query {
            query: "пес".into(),
            kinds: vec![],
            limit: 3,
        }
    }

    #[test]
    fn asks_a_running_dock_and_cleans_up() {
        let dir = std::env::temp_dir().join(format!("lifeos-dock-{}", request_id()));
        fs::create_dir_all(dir.join("responses")).unwrap();
        assert!(exchange(&dir, &query(), Duration::from_secs(1))
            .unwrap_err()
            .contains("not running"));

        fs::write(dir.join("alive"), b"").unwrap();
        let answering = dir.clone();
        let dock = std::thread::spawn(move || loop {
            let found = fs::read_dir(answering.join("requests"))
                .ok()
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .find(|p| p.extension().is_some_and(|e| e == "json"));
            if let Some(request) = found {
                let name = request.file_name().unwrap().to_owned();
                fs::remove_file(request).unwrap();
                let reply = answering.join("responses").join(name);
                fs::write(reply, r#"{"allowed":true}"#).unwrap();
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        });
        let reply = exchange(&dir, &query(), Duration::from_secs(10)).unwrap();
        dock.join().unwrap();
        assert_eq!(reply["allowed"], true);
        assert_eq!(fs::read_dir(dir.join("responses")).unwrap().count(), 0);

        assert!(exchange(&dir, &query(), Duration::from_millis(50))
            .unwrap_err()
            .contains("in time"));
        assert_eq!(fs::read_dir(dir.join("requests")).unwrap().count(), 0);
        fs::remove_dir_all(dir).unwrap();
    }
}
