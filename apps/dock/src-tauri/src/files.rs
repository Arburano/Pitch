//! Файли вибраних тек. Усе, що читає чи видаляє, спершу перевіряє, що шлях лежить у цих теках.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const SKIP: [&str; 4] = [
    "node_modules",
    "$RECYCLE.BIN",
    "System Volume Information",
    "AppData",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FileRef {
    pub path: String,
    pub size: u64,
    pub modified: u64,
}

#[derive(Debug, Serialize)]
pub struct Scan {
    pub files: Vec<FileRef>,
    pub offline: Vec<String>,
}

pub fn file_ref(path: &Path, meta: &fs::Metadata) -> Option<FileRef> {
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(FileRef {
        path: path.to_str()?.to_owned(),
        size: meta.len(),
        modified: u64::try_from(modified.as_millis()).ok()?,
    })
}

/// Теку додаємо, лише якщо це не корінь диска: індексувати (й чистити) всю систему не даємо.
pub fn accept_root(path: &Path) -> Result<PathBuf, String> {
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    if !real.is_dir() || real.parent().is_none() {
        return Err("not a folder that can be indexed".into());
    }
    Ok(path.to_owned())
}

fn walk(dir: &Path, out: &mut Vec<FileRef>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.')
            || name.ends_with(crate::sync::SUFFIX)
            || SKIP.contains(&name.as_ref())
        {
            continue;
        }
        // Тип із запису теки не йде за символьними посиланнями: вони не потрапляють в індекс.
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            // Кеш збірки (cargo та інші позначають його цим файлом).
            if !path.join("CACHEDIR.TAG").exists() {
                walk(&path, out);
            }
        } else if kind.is_file() {
            if let Some(file) = entry.metadata().ok().and_then(|m| file_ref(&path, &m)) {
                out.push(file);
            }
        }
    }
}

pub fn scan(roots: &[PathBuf]) -> Scan {
    let mut files = Vec::new();
    let mut offline = Vec::new();
    for root in roots {
        if fs::read_dir(root).is_ok() {
            walk(root, &mut files);
        } else {
            // Із роздільником у кінці: `/a/photos` не повинен накрити `/a/photos2`.
            offline.push(root.join("").to_string_lossy().into_owned());
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.dedup_by(|a, b| a.path == b.path);
    Scan { files, offline }
}

/// Справжній файл (не посилання) всередині однієї з тек.
pub fn inside(roots: &[PathBuf], path: &str) -> Result<PathBuf, String> {
    let path = Path::new(path);
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    let within = roots
        .iter()
        .filter_map(|r| r.canonicalize().ok())
        .any(|root| real.starts_with(root));
    if !meta.is_file() || !within {
        return Err("outside the indexed folders".into());
    }
    Ok(path.to_owned())
}

pub fn hash(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut sha = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        let read = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        sha.update(&buffer[..read]);
    }
    Ok(sha.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Переносить у кошик лише те, що не змінилося від сканування; повертає шляхи, які не вдалося.
pub fn discard(
    roots: &[PathBuf],
    files: &[FileRef],
    remove: impl Fn(&Path) -> Result<(), String>,
) -> Vec<String> {
    files
        .iter()
        .filter(|wanted| {
            let done = inside(roots, &wanted.path).and_then(|path| {
                let now = path
                    .symlink_metadata()
                    .ok()
                    .and_then(|m| file_ref(&path, &m));
                if now.as_ref() != Some(*wanted) {
                    return Err("changed since the scan".into());
                }
                remove(&path)
            });
            done.is_err()
        })
        .map(|f| f.path.clone())
        .collect()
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

    #[test]
    fn scan_skips_hidden_caches_and_links() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("root");
        write(&root, "a/photo.jpg", "x");
        write(&root, ".secret/key", "x");
        write(&root, "node_modules/x.js", "x");
        write(&root, "build/CACHEDIR.TAG", "x");
        write(&root, "build/out.bin", "x");
        let outside = write(dir.path(), "outside.txt", "x");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, root.join("link.txt")).unwrap();
        let gone = dir.path().join("unplugged");
        let found = scan(&[root.clone(), gone.clone()]);
        assert_eq!(found.files.len(), 1);
        assert!(found.files[0].path.ends_with("photo.jpg"));
        assert_eq!(found.offline, vec![gone.join("").to_string_lossy()]);
        assert!(inside(&[root], outside.to_str().unwrap()).is_err());
    }

    #[test]
    fn discards_only_unchanged_files_inside_roots() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("root");
        write(&root, "old.txt", "one");
        write(&root, "new.txt", "one");
        let outside = write(dir.path(), "outside.txt", "one");
        let roots = vec![root.clone()];
        let mut files = scan(&roots).files;
        files.push(file_ref(&outside, &outside.metadata().unwrap()).unwrap());
        let traversal = root.join("../outside.txt");
        files.push(file_ref(&traversal, &outside.metadata().unwrap()).unwrap());
        write(&root, "new.txt", "edited");
        let failed = discard(&roots, &files, |p| {
            fs::remove_file(p).map_err(|e| e.to_string())
        });
        assert_eq!(failed.len(), 3);
        assert!(!root.join("old.txt").exists());
        assert!(root.join("new.txt").exists());
        assert!(outside.exists());
    }

    #[test]
    fn drive_root_is_rejected_and_hash_matches() {
        assert!(accept_root(Path::new("/")).is_err());
        let dir = tempfile::tempdir().unwrap();
        let file = write(dir.path(), "a.txt", "abc");
        assert_eq!(
            hash(&file).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
