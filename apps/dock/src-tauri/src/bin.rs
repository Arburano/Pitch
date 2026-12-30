//! Власний кошик для Android: там немає системного кошика для довільних файлів. Файл переноситься в
//! приховану теку спільного сховища разом із записом, звідки він, — і його можна повернути.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const DIR: &str = ".lifeos-trash";

#[derive(Debug, Default, Serialize, PartialEq)]
pub struct Summary {
    pub count: usize,
    pub bytes: u64,
}

fn entries(storage: &Path) -> Vec<PathBuf> {
    let Ok(dir) = fs::read_dir(storage.join(DIR)) else {
        return Vec::new();
    };
    dir.flatten()
        .map(|e| e.path())
        .filter(|p| p.join("file").is_file() && p.join("origin").is_file())
        .collect()
}

pub fn put(storage: &Path, path: &Path) -> Result<(), String> {
    let bin = storage.join(DIR);
    fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    // Щоб галерея не показувала викинуте.
    let _ = fs::write(bin.join(".nomedia"), b"");
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let entry = (0u32..)
        .map(|n| bin.join(format!("{stamp}-{n}")))
        .find(|p| !p.exists())
        .ok_or("no free name")?;
    fs::create_dir(&entry).map_err(|e| e.to_string())?;
    let origin = path.to_str().ok_or("path is not text")?;
    let moved =
        fs::write(entry.join("origin"), origin).and_then(|()| fs::rename(path, entry.join("file")));
    if moved.is_err() {
        let _ = fs::remove_dir_all(&entry);
    }
    moved.map_err(|e| e.to_string())
}

pub fn summary(storage: &Path) -> Summary {
    entries(storage)
        .iter()
        .filter_map(|p| p.join("file").metadata().ok())
        .fold(Summary::default(), |s, m| Summary {
            count: s.count + 1,
            bytes: s.bytes + m.len(),
        })
}

/// Запис лежить у спільному сховищі, куди пишуть і інші застосунки: повертаємо лише всередину нього.
fn target(storage: &Path, origin: &str) -> Option<PathBuf> {
    let path = PathBuf::from(origin);
    let plain = path
        .components()
        .all(|c| !matches!(c, Component::ParentDir | Component::CurDir));
    (plain && path.starts_with(storage)).then_some(path)
}

/// Повертає все на місце; відповідь — скільки не вдалося (на старому місці вже є інший файл).
pub fn restore(storage: &Path) -> usize {
    entries(storage)
        .iter()
        .filter(|entry| {
            let done = fs::read_to_string(entry.join("origin"))
                .ok()
                .and_then(|origin| target(storage, &origin))
                .filter(|to| !to.exists())
                .is_some_and(|to| {
                    to.parent()
                        .is_some_and(|dir| fs::create_dir_all(dir).is_ok())
                        && fs::rename(entry.join("file"), to).is_ok()
                });
            if done {
                let _ = fs::remove_dir_all(entry);
            }
            !done
        })
        .count()
}

/// Видаляє назавжди.
pub fn empty(storage: &Path) -> Result<(), String> {
    for entry in entries(storage) {
        fs::remove_dir_all(entry).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, body: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }

    #[test]
    fn moves_counts_and_restores() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("DCIM/a.jpg");
        write(&file, "abc");
        put(dir.path(), &file).unwrap();
        assert!(!file.exists());
        assert_eq!(summary(dir.path()), Summary { count: 1, bytes: 3 });

        write(&file, "new");
        assert_eq!(restore(dir.path()), 1, "never overwrites");
        fs::remove_file(&file).unwrap();
        assert_eq!(restore(dir.path()), 0);
        assert_eq!(fs::read_to_string(&file).unwrap(), "abc");
        assert_eq!(summary(dir.path()), Summary::default());
    }

    #[test]
    fn ignores_tampered_origins_and_empties() {
        let dir = tempfile::tempdir().unwrap();
        let storage = dir.path().join("storage");
        let outside = dir.path().join("outside");
        for (n, origin) in [
            outside.to_string_lossy().into_owned(),
            format!("{}/../outside", storage.display()),
        ]
        .iter()
        .enumerate()
        {
            let entry = storage.join(DIR).join(n.to_string());
            write(&entry.join("origin"), origin);
            write(&entry.join("file"), "x");
        }
        assert_eq!(restore(&storage), 2);
        assert!(!outside.exists());
        empty(&storage).unwrap();
        assert_eq!(summary(&storage).count, 0);
    }
}
