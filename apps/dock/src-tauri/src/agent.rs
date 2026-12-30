//! Запити агента Pitch. Pitch і AI Dock — два застосунки на одному комп'ютері: замість порту чи
//! сервера вони обмінюються файлами в `<config>/lifeos/dock/`. Шукає сторінка AI Dock (там індекс і
//! модель), а що саме вийде за межі застосунку, вирішує цей модуль.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::files;

const POLL: Duration = Duration::from_millis(300);
const BEAT: Duration = Duration::from_secs(2);
/// Відповідь, яку ніхто не забрав, і запит, на який ніхто не чекає.
const STALE: Duration = Duration::from_secs(120);
const SNIPPET: usize = 200;

#[derive(Serialize, Deserialize, Clone, Copy)]
#[serde(default, rename_all = "camelCase")]
pub struct Sharing {
    /// Агент може шукати: отримує назви, теки, типи й дати знайдених файлів.
    pub search: bool,
    /// Ще й уривки тексту зі знайдених файлів (типово вимкнено).
    pub fragments: bool,
}

impl Default for Sharing {
    fn default() -> Self {
        Self {
            search: true,
            fragments: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Query {
    pub id: String,
    pub query: String,
    #[serde(default)]
    pub kinds: Vec<String>,
    pub limit: usize,
}

/// Те, що знайшла сторінка: лише шлях і те, чого Rust сам не знає.
#[derive(Deserialize)]
pub struct Hit {
    pub path: String,
    pub kind: String,
    pub snippet: Option<String>,
    pub at: Option<f64>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub size: u64,
    pub modified: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_seconds: Option<f64>,
}

pub fn mailbox(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("lifeos").join("dock"))
}

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("agent.json"))
}

pub fn sharing(app: &AppHandle) -> Sharing {
    let Ok(path) = settings_file(app) else {
        return Sharing::default();
    };
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or(Sharing {
            // Зіпсований файл — найсуворіше значення.
            search: false,
            fragments: false,
        }),
        Err(_) => Sharing::default(),
    }
}

pub fn save_sharing(app: &AppHandle, value: Sharing) -> Result<(), String> {
    let json = serde_json::to_vec(&value).map_err(|e| e.to_string())?;
    fs::write(settings_file(app)?, json).map_err(|e| e.to_string())
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

/// Корінь архіву `Inbox/`, усередині якого лежить файл: тека з `items/` і `projects/`.
fn vault_of(path: &Path) -> Option<&Path> {
    path.ancestors().skip(1).find(|dir| {
        let has = |name: &str| dir.join(name).is_dir();
        has("items") && has("projects")
    })
}

/// Теми «лише на пристрої». `None` — список прочитати не вдалося.
fn local_only(vault: &Path) -> Option<Vec<String>> {
    let mut ids = Vec::new();
    for entry in fs::read_dir(vault.join("projects")).ok()? {
        let path = entry.ok()?.path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let project = read_json(&path)?;
        if project["localOnly"].as_bool() == Some(true) {
            ids.push(project["id"].as_str()?.to_owned());
        }
    }
    Some(ids)
}

/// Чи можна показати файл агентові. В архіві дозволені лише файли записів, жодна тема яких не
/// позначена «лише на пристрої»; якщо щось не читається, файл не віддається.
pub fn shareable(path: &Path) -> bool {
    let Some(vault) = vault_of(path) else {
        return true;
    };
    let items = vault.join("items");
    let Some(item) = path
        .ancestors()
        .skip(1)
        .take_while(|dir| dir.starts_with(&items))
        .find(|dir| dir.join("item.json").is_file())
    else {
        return false;
    };
    let (Some(json), Some(private)) = (read_json(&item.join("item.json")), local_only(vault))
    else {
        return false;
    };
    let projects = json["projectIds"].as_array().cloned().unwrap_or_default();
    !projects
        .iter()
        .any(|id| id.as_str().is_none_or(|id| private.iter().any(|p| p == id)))
}

/// Перевірена відповідь: лише файли з вибраних тек, без приватного, уривки — з дозволу.
pub fn answer(roots: &[PathBuf], sharing: Sharing, limit: usize, hits: Vec<Hit>) -> Vec<Found> {
    if !sharing.search {
        return Vec::new();
    }
    hits.into_iter()
        .filter_map(|hit| {
            let path = files::inside(roots, &hit.path).ok()?;
            let real = path.canonicalize().ok()?;
            if !shareable(&real) {
                return None;
            }
            let meta = path.metadata().ok()?;
            let file = files::file_ref(&path, &meta)?;
            Some(Found {
                name: path.file_name()?.to_string_lossy().into_owned(),
                path: file.path,
                size: file.size,
                modified: file.modified,
                kind: hit.kind,
                snippet: hit
                    .snippet
                    .filter(|_| sharing.fragments)
                    .map(|s| s.chars().take(SNIPPET).collect()),
                at_seconds: hit.at,
            })
        })
        .take(limit.clamp(1, 20))
        .collect()
}

/// Ім'я файлу відповіді складається з ідентифікатора запиту: лише безпечні символи.
pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn write_response(box_dir: &Path, id: &str, body: &Value) -> Result<(), String> {
    if !safe_id(id) {
        return Err("bad request id".into());
    }
    let dir = box_dir.join("responses");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let part = dir.join(format!("{id}.tmp"));
    fs::write(&part, serde_json::to_vec(body).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    fs::rename(part, dir.join(format!("{id}.json"))).map_err(|e| e.to_string())
}

fn old(path: &Path) -> bool {
    path.metadata()
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age > STALE)
}

/// Забирає нові запити (файл одразу видаляється) і прибирає покинуте.
fn take(box_dir: &Path) -> Vec<Query> {
    let mut queries = Vec::new();
    for (name, keep) in [("requests", false), ("responses", true)] {
        let Ok(entries) = fs::read_dir(box_dir.join(name)) else {
            continue;
        };
        for path in entries.flatten().map(|e| e.path()) {
            if keep {
                if old(&path) {
                    let _ = fs::remove_file(path);
                }
            } else if path.extension().is_some_and(|e| e == "json") {
                let query = read_json(&path)
                    .filter(|_| !old(&path))
                    .and_then(|v| serde_json::from_value::<Query>(v).ok());
                let _ = fs::remove_file(path);
                queries.extend(query.filter(|q| safe_id(&q.id)));
            }
        }
    }
    queries
}

/// Окремий потік, а не таймер сторінки: у захованого вікна таймери сповільнюються, події — ні.
pub fn watch(app: AppHandle) {
    let Ok(dir) = mailbox(&app) else {
        return;
    };
    std::thread::spawn(move || {
        let mut beat: Option<Instant> = None;
        loop {
            if beat.is_none_or(|at| at.elapsed() >= BEAT) {
                let _ = fs::create_dir_all(dir.join("requests"));
                let _ = fs::write(dir.join("alive"), b"");
                beat = Some(Instant::now());
            }
            for query in take(&dir) {
                let _ = app.emit("agent-search", query);
            }
            std::thread::sleep(POLL);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = dir.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, body).unwrap();
        path
    }

    fn hit(path: &Path) -> Hit {
        Hit {
            path: path.to_string_lossy().into_owned(),
            kind: "document".into(),
            snippet: Some("секретний текст".into()),
            at: None,
        }
    }

    const ON: Sharing = Sharing {
        search: true,
        fragments: false,
    };

    #[test]
    fn private_topics_and_vault_internals_never_leave() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Inbox");
        write(&root, "projects/a.json", r#"{"id":"open"}"#);
        write(
            &root,
            "projects/b.json",
            r#"{"id":"mine","localOnly":true}"#,
        );
        write(
            &root,
            "items/2026/12/1/item.json",
            r#"{"projectIds":["open"]}"#,
        );
        let public = write(&root, "items/2026/12/1/raw.txt", "x");
        write(
            &root,
            "items/2026/12/2/item.json",
            r#"{"projectIds":["open","mine"]}"#,
        );
        let private = write(&root, "items/2026/12/2/media/a.jpg", "x");
        write(&root, "items/2026/12/3/item.json", "broken");
        let broken = write(&root, "items/2026/12/3/raw.txt", "x");
        let trashed = write(&root, "trash/4/raw.txt", "x");
        let outside = write(dir.path(), "other.txt", "x");
        let note = write(&root.join("../notes"), "plan.md", "x");

        let roots = vec![root.clone(), dir.path().join("notes")];
        let all = [&public, &private, &broken, &trashed, &outside, &note];
        let found = answer(&roots, ON, 20, all.iter().map(|p| hit(p)).collect());
        let names: Vec<_> = found.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["raw.txt", "plan.md"]);
        assert!(found.iter().all(|f| f.snippet.is_none()));
    }

    #[test]
    fn fragments_and_search_follow_the_switches() {
        let dir = tempfile::tempdir().unwrap();
        let file = write(dir.path(), "a.md", "x");
        let roots = vec![dir.path().to_owned()];
        let on = Sharing {
            search: true,
            fragments: true,
        };
        let found = answer(&roots, on, 5, vec![hit(&file)]);
        assert_eq!(found[0].snippet.as_deref(), Some("секретний текст"));
        let off = Sharing {
            search: false,
            fragments: true,
        };
        assert!(answer(&roots, off, 5, vec![hit(&file)]).is_empty());
    }

    #[test]
    fn takes_requests_once_and_rejects_path_like_ids() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            "requests/a.json",
            r#"{"id":"a-1","query":"пес","limit":5}"#,
        );
        write(
            dir.path(),
            "requests/b.json",
            r#"{"id":"../x","query":"q","limit":5}"#,
        );
        let queries = take(dir.path());
        assert_eq!(queries.len(), 1);
        assert_eq!(queries[0].id, "a-1");
        assert!(take(dir.path()).is_empty());
        assert!(write_response(dir.path(), "../x", &Value::Null).is_err());
    }
}
