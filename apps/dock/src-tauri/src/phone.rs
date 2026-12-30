//! Android: спільне сховище замість системного діалогу тек і власний кошик. Читати й переносити
//! файли дає дозвіл «Доступ до всіх файлів» (MainActivity).

use std::fs;
use std::path::{Path, PathBuf};

/// Спільне сховище основного користувача.
pub fn storage() -> PathBuf {
    PathBuf::from("/storage/emulated/0")
}

/// Теки, які можна додати: верхній рівень сховища без прихованих і без даних застосунків.
pub fn choices(storage: &Path) -> Vec<PathBuf> {
    let Ok(dir) = fs::read_dir(storage) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = dir
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            !name.starts_with('.') && name != "Android"
        })
        .map(|e| e.path())
        .collect();
    found.sort();
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_only_visible_user_folders() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["DCIM", "Android", ".lifeos-trash", "Download"] {
            fs::create_dir(dir.path().join(name)).unwrap();
        }
        fs::write(dir.path().join("file.txt"), "x").unwrap();
        assert_eq!(
            choices(dir.path()),
            [dir.path().join("DCIM"), dir.path().join("Download")]
        );
    }
}
