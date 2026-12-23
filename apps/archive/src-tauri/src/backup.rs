//! Потокові zip-копії `Inbox/` (docs/port/DECISIONS.md, «Налаштування бекапу»).
//!
//! Які файли брати й що відновлювати, вирішує TS (`packages/vault`); тут — лише запис і читання
//! zip частинами, щоб розмір копії не обмежувався пам'яттю WebView. WebView не довіряємо:
//! корінь — лише поточна тека архіву, кожен шлях лишається всередині неї після канонізації,
//! копії — лише в дозволених теках бекапу, розпакування ніколи не перезаписує файли.

use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_fs::FsExt;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// Подія прогресу для WebView: `{ id, done, total }` (кількість файлів).
pub const PROGRESS_EVENT: &str = "backup-progress";
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const PARTIAL: &str = ".partial";
/// Вже стиснені формати пишуться без deflate — економить CPU на телефоні.
const STORED_EXT: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "gif", "heic", "avif", "mp4", "m4a", "mp3", "webm", "mkv", "ogg",
    "opus", "zip", "gz",
];

/// Що дозволено зараз: тека архіву (після `allow_inbox`) і теки копій (після `allow_backup_dir`).
#[derive(Clone, Debug, Default)]
pub struct Policy {
    inbox: Option<PathBuf>,
    backup_dirs: Vec<PathBuf>,
    /// `$DOCUMENT/ShareArchive`: типові `Inbox/` і `Backups/` дозволені завжди.
    share_archive: Option<PathBuf>,
}

/// Стан застосунку (Tauri `manage`).
pub struct Allowed(Mutex<Policy>);

impl Allowed {
    pub fn new(share_archive: Option<PathBuf>) -> Self {
        Self(Mutex::new(Policy {
            share_archive,
            ..Policy::default()
        }))
    }

    pub fn set_inbox(&self, real: PathBuf) {
        self.lock().inbox = Some(real);
    }

    /// Чи лежить (канонічний) файл у поточній теці архіву.
    pub fn in_inbox(&self, real: &Path) -> bool {
        self.lock().inside_inbox(real)
    }

    fn snapshot(&self) -> Policy {
        self.lock().clone()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Policy> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn canon_or_self(p: &Path) -> PathBuf {
    p.canonicalize().unwrap_or_else(|_| p.to_path_buf())
}

impl Policy {
    fn default_backups(&self) -> Option<PathBuf> {
        self.share_archive.as_ref().map(|d| d.join("Backups"))
    }

    /// Теки архіву, з якими можна працювати (канонічні).
    fn inboxes(&self) -> Vec<PathBuf> {
        let mut out: Vec<PathBuf> = self.inbox.iter().cloned().collect();
        if let Some(d) = &self.share_archive {
            out.push(canon_or_self(&d.join("Inbox")));
        }
        out
    }

    fn backup_dirs(&self) -> Vec<PathBuf> {
        let mut out = self.backup_dirs.clone();
        if let Some(d) = self.default_backups() {
            out.push(canon_or_self(&d));
        }
        out
    }

    fn inside_inbox(&self, p: &Path) -> bool {
        self.inboxes().iter().any(|i| p.starts_with(i))
    }

    /// `root` має бути саме поточною текою архіву.
    pub fn root(&self, root: &str) -> Result<PathBuf, String> {
        let real = Path::new(root)
            .canonicalize()
            .map_err(|e| format!("Archive folder: {e}"))?;
        if self.inboxes().contains(&real) {
            Ok(real)
        } else {
            Err("Not the current archive folder".into())
        }
    }

    /// Файл у дозволеній теці копій (не в теці архіву). Типова `Backups/` створюється за потреби.
    pub fn backup_file(&self, path: &str, create_default: bool) -> Result<PathBuf, String> {
        let path = Path::new(path);
        if !path.is_absolute() {
            return Err("The backup path must be absolute".into());
        }
        let name = match path.file_name() {
            Some(n) if !n.is_empty() => n.to_owned(),
            _ => return Err("The backup path has no file name".into()),
        };
        let parent = path.parent().ok_or("The backup path has no folder")?;
        if create_default && !parent.exists() && self.default_backups().as_deref() == Some(parent) {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let parent = parent
            .canonicalize()
            .map_err(|e| format!("Backup folder: {e}"))?;
        if !self.backup_dirs().iter().any(|d| parent.starts_with(d)) {
            return Err("The folder is not an allowed backup folder".into());
        }
        if self.inside_inbox(&parent) {
            return Err("Backups cannot live inside the archive folder".into());
        }
        Ok(parent.join(name))
    }

    /// Тека копій для `backup_list_dir` (типова може ще не існувати).
    fn backup_dir(&self, dir: &str) -> Result<Option<PathBuf>, String> {
        let dir = Path::new(dir);
        if !dir.is_absolute() {
            return Err("The backup folder must be an absolute path".into());
        }
        if !dir.exists() && self.default_backups().as_deref() == Some(dir) {
            return Ok(None);
        }
        let real = dir.canonicalize().map_err(|e| e.to_string())?;
        if !self.backup_dirs().iter().any(|d| real.starts_with(d)) || self.inside_inbox(&real) {
            return Err("The folder is not an allowed backup folder".into());
        }
        Ok(Some(real))
    }

    fn add_backup_dir(&mut self, real: PathBuf) -> Result<(), String> {
        if self.inside_inbox(&real) {
            return Err("The backup folder cannot be inside the archive folder".into());
        }
        if !self.backup_dirs.contains(&real) {
            self.backup_dirs.push(real);
        }
        Ok(())
    }
}

/// Posix-шлях відносно кореня без `..`, `.`, порожніх сегментів, `\` і `:` (Windows-диски, ADS).
pub fn rel_path(name: &str) -> Result<PathBuf, String> {
    let bad = || format!("Unsafe path in backup: {name}");
    if name.is_empty() || name.contains('\\') || name.contains(':') || name.contains('\0') {
        return Err(bad());
    }
    let mut out = PathBuf::new();
    for seg in name.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(bad());
        }
        out.push(seg);
    }
    if !out.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(bad());
    }
    Ok(out)
}

/// Існуючий файл під `root` (після розкриття символьних посилань).
fn source_in(root: &Path, name: &str) -> Result<PathBuf, String> {
    let real = root
        .join(rel_path(name)?)
        .canonicalize()
        .map_err(|e| format!("{name}: {e}"))?;
    if !real.starts_with(root) {
        return Err(format!("{name}: outside the archive folder"));
    }
    Ok(real)
}

fn with_suffix(p: &Path, suffix: &str) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

fn method_for(name: &str) -> CompressionMethod {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    match ext {
        Some(e) if !name.ends_with('/') && STORED_EXT.contains(&e.as_str()) => {
            CompressionMethod::Stored
        }
        _ => CompressionMethod::Deflated,
    }
}

/// Прогрес не частіше ніж раз на ~200 мс; перша й остання точки — завжди.
struct Throttle<'a> {
    last: Option<Instant>,
    sink: &'a mut dyn FnMut(u64, u64),
}

impl<'a> Throttle<'a> {
    fn new(sink: &'a mut dyn FnMut(u64, u64)) -> Self {
        Self { last: None, sink }
    }

    fn tick(&mut self, done: u64, total: u64) {
        let due = match self.last {
            None => true,
            Some(t) => t.elapsed() >= PROGRESS_EVERY,
        };
        if due || done == total {
            self.last = Some(Instant::now());
            (self.sink)(done, total);
        }
    }
}

/// Пише `files` (posix, відносно `root`) у `dest` через `dest.partial`; повертає розмір zip.
pub fn write_zip(
    dest: &Path,
    root: &Path,
    files: &[String],
    progress: &mut dyn FnMut(u64, u64),
) -> Result<u64, String> {
    if fs::symlink_metadata(dest).is_ok() {
        return Err(format!("{}: already exists", dest.display()));
    }
    let partial = with_suffix(dest, PARTIAL);
    if fs::symlink_metadata(&partial).is_ok_and(|m| m.is_file()) {
        // Залишок перерваного запису (наш тимчасовий файл), інакше create_new падав би завжди.
        fs::remove_file(&partial).map_err(|e| e.to_string())?;
    }
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&partial)
        .map_err(|e| format!("{}: {e}", partial.display()))?;
    let total = files.len() as u64;
    let mut throttle = Throttle::new(progress);
    throttle.tick(0, total);
    let result = (|| -> Result<(), String> {
        let mut zip = ZipWriter::new(BufWriter::new(file));
        for (i, name) in files.iter().enumerate() {
            let src = source_in(root, name)?;
            let mut f = File::open(&src).map_err(|e| format!("{name}: {e}"))?;
            let meta = f.metadata().map_err(|e| format!("{name}: {e}"))?;
            if !meta.is_file() {
                return Err(format!("{name}: not a file"));
            }
            let opts = SimpleFileOptions::default()
                .compression_method(method_for(name))
                .large_file(meta.len() >= u64::from(u32::MAX));
            zip.start_file(name.as_str(), opts)
                .map_err(|e| format!("{name}: {e}"))?;
            io::copy(&mut f, &mut zip).map_err(|e| format!("{name}: {e}"))?;
            throttle.tick(i as u64 + 1, total);
        }
        let mut out = zip.finish().map_err(|e| e.to_string())?;
        out.flush().map_err(|e| e.to_string())?;
        out.get_ref().sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&partial);
        return Err(e);
    }
    // Наявну копію не замінюємо, навіть якщо вона з'явилась під час запису.
    let placed = if fs::symlink_metadata(dest).is_ok() {
        Err(format!("{}: already exists", dest.display()))
    } else {
        fs::rename(&partial, dest).map_err(|e| e.to_string())
    };
    if let Err(e) = placed {
        let _ = fs::remove_file(&partial);
        return Err(e);
    }
    fs::metadata(dest)
        .map(|m| m.len())
        .map_err(|e| e.to_string())
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub size: u64,
}

/// Файли в zip (без тек): назва й розмір розпакованого вмісту.
pub fn list_zip(path: &Path) -> Result<Vec<Entry>, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(archive.len());
    for i in 0..archive.len() {
        let entry = archive.by_index_raw(i).map_err(|e| e.to_string())?;
        if !entry.is_dir() {
            out.push(Entry {
                name: entry.name().to_owned(),
                size: entry.size(),
            });
        }
    }
    Ok(out)
}

/// Створює теку `rel.parent()` під `root`, не виходячи за нього через посилання.
fn ensure_parent(root: &Path, rel: &Path) -> Result<PathBuf, String> {
    let parent = rel
        .parent()
        .map(|p| root.join(p))
        .unwrap_or(root.to_path_buf());
    let mut existing = parent.as_path();
    while !existing.exists() {
        existing = existing.parent().ok_or("Bad path")?;
    }
    let escapes = |p: &Path| -> Result<bool, String> {
        Ok(!p
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(root))
    };
    if escapes(existing)? {
        return Err(format!("{}: outside the archive folder", rel.display()));
    }
    fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let real = parent.canonicalize().map_err(|e| e.to_string())?;
    if !real.starts_with(root) {
        return Err(format!("{}: outside the archive folder", rel.display()));
    }
    Ok(real)
}

/// Розпаковує `names` у `root`: лише відсутні файли, через `name.partial` → rename.
/// Наявні файли пропускаються (відновлення лише додає).
pub fn extract_zip(
    path: &Path,
    root: &Path,
    names: &[String],
    strip_prefix: Option<&str>,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<(), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let total = names.len() as u64;
    let mut throttle = Throttle::new(progress);
    throttle.tick(0, total);
    for (i, name) in names.iter().enumerate() {
        let full = rel_path(name)?;
        // Старі копії мають записи `Inbox/...`: пишемо в root/(name без префікса).
        let rel = match strip_prefix.filter(|p| !p.is_empty()) {
            Some(prefix) => rel_path(
                name.strip_prefix(prefix)
                    .ok_or_else(|| format!("{name}: does not start with {prefix}"))?,
            )?,
            None => full.clone(),
        };
        let mut entry = archive.by_name(name).map_err(|e| format!("{name}: {e}"))?;
        if entry.enclosed_name().as_deref() != Some(full.as_path()) {
            return Err(format!("Unsafe path in backup: {name}"));
        }
        if !entry.is_dir() {
            let dir = ensure_parent(root, &rel)?;
            let target = dir.join(rel.file_name().ok_or("Bad path")?);
            if fs::symlink_metadata(&target).is_err() {
                let partial = with_suffix(&target, PARTIAL);
                if fs::symlink_metadata(&partial).is_ok_and(|m| m.is_file()) {
                    // Залишок перерваного відновлення.
                    fs::remove_file(&partial).map_err(|e| e.to_string())?;
                }
                let mut out = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&partial)
                    .map_err(|e| format!("{name}: {e}"))?;
                let copied = io::copy(&mut entry, &mut out).and_then(|_| out.sync_all());
                drop(out);
                let placed = copied.map_err(|e| format!("{name}: {e}")).and_then(|()| {
                    if fs::symlink_metadata(&target).is_ok() {
                        // Хтось створив файл, поки ми писали: не перезаписуємо.
                        fs::remove_file(&partial).map_err(|e| e.to_string())
                    } else {
                        fs::rename(&partial, &target).map_err(|e| format!("{name}: {e}"))
                    }
                });
                if let Err(e) = placed {
                    let _ = fs::remove_file(&partial);
                    return Err(e);
                }
            }
        }
        throttle.tick(i as u64 + 1, total);
    }
    Ok(())
}

/// Назви копій, які застосунок сам створює й може видаляти при ротації.
pub fn is_rotation_name(name: &str) -> bool {
    name.len() > "share-archive-.zip".len()
        && name.starts_with("share-archive-")
        && name.ends_with(".zip")
        && !name.contains(['/', '\\'])
}

/// `share-archive-*.zip` у теці (без `.partial`).
pub fn list_dir(dir: &Path) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for item in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let Some(name) = item.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let meta = item.metadata().map_err(|e| e.to_string())?;
        if meta.is_file() && is_rotation_name(&name) {
            out.push(Entry {
                name,
                size: meta.len(),
            });
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

// ---------- Tauri commands ----------

fn policy(app: &AppHandle) -> Policy {
    app.state::<Allowed>().snapshot()
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    id: &'a str,
    done: u64,
    total: u64,
}

fn emitter(app: AppHandle, id: Option<String>) -> impl FnMut(u64, u64) {
    move |done, total| {
        if let Some(id) = &id {
            let _ = app.emit(PROGRESS_EVENT, Progress { id, done, total });
        }
    }
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// Zip, який можна читати: у дозволеній теці копій або обраний у діалозі (fs-scope плагіна).
fn readable_zip(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    if let Ok(p) = policy(app).backup_file(path, false) {
        return Ok(p);
    }
    let scope = app.fs_scope();
    scoped_zip(path, |p| scope.is_allowed(p))
}

/// Файл з fs-scope: перевіряється канонічний шлях, тож посилання за межі scope не працює.
fn scoped_zip(path: &str, is_allowed: impl Fn(&Path) -> bool) -> Result<PathBuf, String> {
    let denied = || "The backup file is not in an allowed folder".to_string();
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err(denied());
    }
    let real = p.canonicalize().map_err(|_| denied())?;
    if real.is_file() && is_allowed(&real) {
        Ok(real)
    } else {
        Err(denied())
    }
}

#[derive(Serialize)]
pub struct Written {
    bytes: u64,
}

#[tauri::command]
pub async fn backup_write_zip(
    app: AppHandle,
    dest: String,
    root: String,
    files: Vec<String>,
    id: Option<String>,
) -> Result<Written, String> {
    let pol = policy(&app);
    blocking(move || {
        let root = pol.root(&root)?;
        let dest = pol.backup_file(&dest, true)?;
        if !dest
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(".zip")
        {
            return Err("The backup file must be a .zip".into());
        }
        let bytes = write_zip(&dest, &root, &files, &mut emitter(app, id))?;
        Ok(Written { bytes })
    })
    .await
}

#[tauri::command]
pub async fn backup_list_zip(app: AppHandle, path: String) -> Result<Vec<Entry>, String> {
    let path = readable_zip(&app, &path)?;
    blocking(move || list_zip(&path)).await
}

#[tauri::command]
pub async fn backup_extract_zip(
    app: AppHandle,
    path: String,
    root: String,
    names: Vec<String>,
    strip_prefix: Option<String>,
    id: Option<String>,
) -> Result<(), String> {
    let path = readable_zip(&app, &path)?;
    let root = policy(&app).root(&root)?;
    blocking(move || {
        extract_zip(
            &path,
            &root,
            &names,
            strip_prefix.as_deref(),
            &mut emitter(app, id),
        )
    })
    .await
}

/// Дозволяє теку для копій на час роботи: абсолютна, існує, не корінь/домашня, не в теці архіву.
#[tauri::command]
pub fn allow_backup_dir(app: AppHandle, path: String) -> Result<String, String> {
    let home = app.path().home_dir().ok();
    let real = crate::inbox::check(Path::new(&path), home.as_deref())?;
    app.state::<Allowed>().lock().add_backup_dir(real.clone())?;
    Ok(real.to_string_lossy().into_owned())
}

/// Ротація: видаляє лише `share-archive-*.zip` у дозволеній теці копій.
#[tauri::command]
pub fn backup_delete(app: AppHandle, path: String) -> Result<(), String> {
    let file = policy(&app).backup_file(&path, false)?;
    let name = file.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !is_rotation_name(name) {
        return Err("Only share-archive-*.zip backups can be deleted".into());
    }
    let meta = fs::symlink_metadata(&file).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Not a file".into());
    }
    fs::remove_file(&file).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn backup_list_dir(app: AppHandle, dir: String) -> Result<Vec<Entry>, String> {
    let dir = policy(&app).backup_dir(&dir)?;
    blocking(move || dir.map_or(Ok(Vec::new()), |d| list_dir(&d))).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    fn put(root: &Path, rel: &str, body: &[u8]) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    /// `$DOCUMENT/ShareArchive` з `Inbox/` у тимчасовій теці.
    fn setup() -> (TempDir, Policy, PathBuf) {
        let tmp = TempDir::new().unwrap();
        let sa = tmp.path().canonicalize().unwrap().join("ShareArchive");
        let inbox = sa.join("Inbox");
        fs::create_dir_all(&inbox).unwrap();
        put(
            &inbox,
            "items/a/item.json",
            br#"{"id":"a","text":"hello hello hello"}"#,
        );
        put(&inbox, "items/a/photo.jpg", &[0xff, 0xd8, 0xff, 1, 2, 3]);
        put(&inbox, "projects/p.json", b"{}");
        let pol = Policy {
            share_archive: Some(sa),
            ..Policy::default()
        };
        (tmp, pol, inbox)
    }

    #[test]
    fn rel_path_rejects_escapes() {
        assert!(rel_path("items/2026/x.json").is_ok());
        for bad in [
            "", "../x", "/abs", "a/../b", "a//b", "./a", "a/", "a\\b", "C:x", "a/./b",
        ] {
            assert!(rel_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn roundtrip_with_progress_and_compression() {
        let (tmp, pol, inbox) = setup();
        let root = pol.root(inbox.to_str().unwrap()).unwrap();
        let dest = pol
            .backup_file(
                tmp.path()
                    .join("ShareArchive/Backups/share-archive-1.zip")
                    .to_str()
                    .unwrap(),
                true,
            )
            .unwrap();
        let files = s(&["items/a/item.json", "items/a/photo.jpg", "projects/p.json"]);
        let mut seen = Vec::new();
        let bytes = write_zip(&dest, &root, &files, &mut |d, t| seen.push((d, t))).unwrap();
        assert_eq!(bytes, fs::metadata(&dest).unwrap().len());
        assert!(!with_suffix(&dest, PARTIAL).exists());
        assert_eq!(seen.first(), Some(&(0, 3)));
        assert_eq!(seen.last(), Some(&(3, 3)));

        let mut z = ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        assert_eq!(
            z.by_name("items/a/photo.jpg").unwrap().compression(),
            CompressionMethod::Stored
        );
        assert_eq!(
            z.by_name("items/a/item.json").unwrap().compression(),
            CompressionMethod::Deflated
        );

        let listed = list_zip(&dest).unwrap();
        assert_eq!(listed.len(), 3);
        assert!(listed.contains(&Entry {
            name: "items/a/photo.jpg".into(),
            size: 6
        }));

        // Відновлення в іншу теку: лише відсутнє, наявне не перезаписується.
        let other = tmp.path().join("restore");
        fs::create_dir_all(&other).unwrap();
        let other = other.canonicalize().unwrap();
        put(&other, "projects/p.json", b"KEEP");
        extract_zip(&dest, &other, &files, None, &mut |_, _| {}).unwrap();
        assert_eq!(fs::read(other.join("projects/p.json")).unwrap(), b"KEEP");
        assert_eq!(
            fs::read(other.join("items/a/photo.jpg")).unwrap(),
            [0xff, 0xd8, 0xff, 1, 2, 3]
        );
        assert!(!other.join("items/a/item.json.partial").exists());

        assert_eq!(list_dir(dest.parent().unwrap()).unwrap().len(), 1);
    }

    #[test]
    fn write_failure_leaves_nothing() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        let dest = tmp.path().join("out.zip");
        for files in [s(&["items/a/item.json", "missing.json"]), s(&["../x"])] {
            assert!(write_zip(&dest, &root, &files, &mut |_, _| {}).is_err());
            assert!(!dest.exists());
            assert!(!with_suffix(&dest, PARTIAL).exists());
        }
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_cannot_escape_root() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        fs::write(tmp.path().join("secret.txt"), b"x").unwrap();
        std::os::unix::fs::symlink(tmp.path().join("secret.txt"), root.join("link.txt")).unwrap();
        std::os::unix::fs::symlink(tmp.path(), root.join("out")).unwrap();
        let dest = tmp.path().join("o.zip");
        assert!(write_zip(&dest, &root, &s(&["link.txt"]), &mut |_, _| {}).is_err());

        let mut w = ZipWriter::new(File::create(&dest).unwrap());
        w.start_file("out/evil.txt", SimpleFileOptions::default())
            .unwrap();
        w.write_all(b"evil").unwrap();
        w.finish().unwrap();
        assert!(extract_zip(&dest, &root, &s(&["out/evil.txt"]), None, &mut |_, _| {}).is_err());
        assert!(!tmp.path().join("evil.txt").exists());
    }

    #[test]
    fn zip_slip_is_rejected() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        let zip = tmp.path().join("evil.zip");
        let mut w = ZipWriter::new(File::create(&zip).unwrap());
        for name in ["../evil.txt", "/abs.txt"] {
            w.start_file(name, SimpleFileOptions::default()).unwrap();
            w.write_all(b"evil").unwrap();
        }
        w.finish().unwrap();
        for name in ["../evil.txt", "/abs.txt"] {
            assert!(extract_zip(&zip, &root, &s(&[name]), None, &mut |_, _| {}).is_err());
        }
        assert!(!tmp.path().join("ShareArchive/evil.txt").exists());
        assert!(extract_zip(&zip, &root, &s(&["nope.txt"]), None, &mut |_, _| {}).is_err());
    }

    #[test]
    fn policy_limits_roots_and_destinations() {
        let (tmp, mut pol, inbox) = setup();
        assert!(pol.root(inbox.to_str().unwrap()).is_ok());
        assert!(pol.root(tmp.path().to_str().unwrap()).is_err());
        assert!(pol.root(inbox.join("items").to_str().unwrap()).is_err());

        let elsewhere = tmp.path().join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        let elsewhere = elsewhere.canonicalize().unwrap();
        let dest = elsewhere.join("share-archive-2.zip");
        assert!(pol.backup_file(dest.to_str().unwrap(), true).is_err());
        assert!(pol.backup_file("relative/x.zip", true).is_err());
        assert!(pol
            .backup_file(inbox.join("share-archive-3.zip").to_str().unwrap(), true)
            .is_err());
        assert!(pol.add_backup_dir(inbox.join("items")).is_err());

        pol.add_backup_dir(elsewhere.clone()).unwrap();
        assert_eq!(pol.backup_file(dest.to_str().unwrap(), true).unwrap(), dest);

        // Обрана тека архіву стає дозволеним коренем.
        pol.inbox = Some(elsewhere.clone());
        assert!(pol.root(elsewhere.to_str().unwrap()).is_ok());
        assert!(pol.backup_file(dest.to_str().unwrap(), true).is_err());

        // Типова тека копій ще не існує: список порожній, а не помилка.
        let backups = tmp
            .path()
            .canonicalize()
            .unwrap()
            .join("ShareArchive/Backups");
        assert_eq!(pol.backup_dir(backups.to_str().unwrap()).unwrap(), None);
    }

    #[test]
    fn stale_partial_does_not_block_writes() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        let dest = tmp.path().join("x.zip");
        fs::write(with_suffix(&dest, PARTIAL), b"crash leftover").unwrap();
        write_zip(&dest, &root, &s(&["projects/p.json"]), &mut |_, _| {}).unwrap();
        assert!(dest.exists());
        assert!(!with_suffix(&dest, PARTIAL).exists());
    }

    #[cfg(unix)]
    #[test]
    fn scope_check_uses_canonical_path() {
        let tmp = TempDir::new().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let (scoped, outside) = (base.join("scoped"), base.join("outside"));
        fs::create_dir_all(&scoped).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("b.zip"), b"").unwrap();
        fs::write(scoped.join("a.zip"), b"").unwrap();
        std::os::unix::fs::symlink(outside.join("b.zip"), scoped.join("link.zip")).unwrap();
        let allowed = |p: &Path| p.starts_with(&scoped);
        let ok = scoped.join("a.zip");
        assert_eq!(scoped_zip(ok.to_str().unwrap(), allowed).unwrap(), ok);
        let link = scoped.join("link.zip");
        assert!(scoped_zip(link.to_str().unwrap(), allowed).is_err());
        assert!(scoped_zip("relative.zip", allowed).is_err());
    }

    #[test]
    fn write_never_replaces_existing_zip() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        let dest = tmp.path().join("share-archive-1.zip");
        fs::write(&dest, b"OLD").unwrap();
        assert!(write_zip(&dest, &root, &s(&["projects/p.json"]), &mut |_, _| {}).is_err());
        assert_eq!(fs::read(&dest).unwrap(), b"OLD");
        assert!(!with_suffix(&dest, PARTIAL).exists());
    }

    #[test]
    fn strip_prefix_for_old_backups() {
        let (tmp, _pol, inbox) = setup();
        let root = inbox.canonicalize().unwrap();
        let zip = tmp.path().join("old.zip");
        let mut w = ZipWriter::new(File::create(&zip).unwrap());
        for name in [
            "Inbox/items/b/item.json",
            "Inbox/../evil.txt",
            "other/x.txt",
        ] {
            w.start_file(name, SimpleFileOptions::default()).unwrap();
            w.write_all(b"b").unwrap();
        }
        w.finish().unwrap();
        let p = Some("Inbox/");
        extract_zip(
            &zip,
            &root,
            &s(&["Inbox/items/b/item.json"]),
            p,
            &mut |_, _| {},
        )
        .unwrap();
        assert_eq!(fs::read(root.join("items/b/item.json")).unwrap(), b"b");
        assert!(!root.join("Inbox").exists());
        // Наявне не перезаписується й зі стриманим префіксом.
        extract_zip(
            &zip,
            &root,
            &s(&["Inbox/items/b/item.json"]),
            p,
            &mut |_, _| {},
        )
        .unwrap();
        for bad in ["other/x.txt", "Inbox/../evil.txt", "Inbox/"] {
            assert!(
                extract_zip(&zip, &root, &s(&[bad]), p, &mut |_, _| {}).is_err(),
                "{bad}"
            );
        }
        assert!(!tmp.path().join("ShareArchive/evil.txt").exists());
    }

    #[test]
    fn rotation_names() {
        assert!(is_rotation_name("share-archive-2026-12-12.zip"));
        for bad in [
            "share-archive-.zip",
            "item.json",
            "share-archive-1.zip.partial",
            "x/share-archive-1.zip",
        ] {
            assert!(!is_rotation_name(bad), "{bad}");
        }
    }
}
