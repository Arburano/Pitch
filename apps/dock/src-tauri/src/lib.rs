mod agent;
mod files;

use files::{FileRef, Scan};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Аргумент запуску разом із системою: вікно не показуємо, лише трей.
const HIDDEN: &str = "--hidden";

/// Теки, вибрані власником. Змінює їх тільки Rust (системний діалог), тож сторінка не може
/// сама розширити, що читати й видаляти.
struct Roots(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
struct Root {
    path: String,
    name: String,
}

fn list(roots: &[PathBuf]) -> Vec<Root> {
    roots
        .iter()
        .map(|path| Root {
            path: path.to_string_lossy().into_owned(),
            name: path
                .file_name()
                .unwrap_or(path.as_os_str())
                .to_string_lossy()
                .into_owned(),
        })
        .collect()
}

fn current(state: &State<'_, Roots>) -> Vec<PathBuf> {
    state.0.lock().map(|r| r.clone()).unwrap_or_default()
}

fn config(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("roots.json"))
}

fn save(app: &AppHandle, roots: &[PathBuf]) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(roots).map_err(|e| e.to_string())?;
    std::fs::write(config(app)?, json).map_err(|e| e.to_string())
}

fn allow(app: &AppHandle, root: &PathBuf) {
    // Без дозволу мініатюри й модель не прочитають файл; сканування від цього не залежить.
    let _ = app.asset_protocol_scope().allow_directory(root, true);
}

#[tauri::command]
fn dock_roots(state: State<'_, Roots>) -> Vec<Root> {
    list(&current(&state))
}

#[tauri::command]
async fn dock_add_folder(app: AppHandle, state: State<'_, Roots>) -> Result<Vec<Root>, String> {
    let mut roots = current(&state);
    if let Some(picked) = app.dialog().file().blocking_pick_folder() {
        let root = files::accept_root(&picked.into_path().map_err(|e| e.to_string())?)?;
        if !roots.contains(&root) {
            allow(&app, &root);
            roots.push(root);
            save(&app, &roots)?;
            *state.0.lock().map_err(|e| e.to_string())? = roots.clone();
        }
    }
    Ok(list(&roots))
}

#[tauri::command]
fn dock_remove_folder(
    app: AppHandle,
    state: State<'_, Roots>,
    path: String,
) -> Result<Vec<Root>, String> {
    let mut roots = state.0.lock().map_err(|e| e.to_string())?;
    roots.retain(|r| r.to_string_lossy() != path);
    save(&app, &roots)?;
    Ok(list(&roots))
}

#[tauri::command]
async fn dock_scan(state: State<'_, Roots>) -> Result<Scan, String> {
    let roots = current(&state);
    tauri::async_runtime::spawn_blocking(move || files::scan(&roots))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn dock_hash(state: State<'_, Roots>, path: String) -> Result<String, String> {
    let path = files::inside(&current(&state), &path)?;
    tauri::async_runtime::spawn_blocking(move || files::hash(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn dock_trash(state: State<'_, Roots>, files: Vec<FileRef>) -> Result<Vec<String>, String> {
    let roots = current(&state);
    tauri::async_runtime::spawn_blocking(move || {
        files::discard(&roots, &files, |p| {
            trash::delete(p).map_err(|e| e.to_string())
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn dock_reveal(app: AppHandle, state: State<'_, Roots>, path: String) -> Result<(), String> {
    let path = files::inside(&current(&state), &path)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn dock_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn dock_set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let auto = app.autolaunch();
    let done = if on { auto.enable() } else { auto.disable() };
    done.map_err(|e| e.to_string())
}

#[tauri::command]
fn dock_sharing(app: AppHandle) -> agent::Sharing {
    agent::sharing(&app)
}

#[tauri::command]
fn dock_set_sharing(app: AppHandle, sharing: agent::Sharing) -> Result<(), String> {
    agent::save_sharing(&app, sharing)
}

#[tauri::command]
async fn dock_answer(
    app: AppHandle,
    state: State<'_, Roots>,
    id: String,
    limit: usize,
    hits: Vec<agent::Hit>,
    indexed: usize,
    total: usize,
) -> Result<(), String> {
    let roots = current(&state);
    let sharing = agent::sharing(&app);
    let dir = agent::mailbox(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let results = agent::answer(&roots, sharing, limit, hits);
        let body = serde_json::json!({
            "allowed": sharing.search,
            "fragments": sharing.fragments,
            "results": results,
            "indexed": indexed,
            "total": total,
        });
        agent::write_response(&dir, &id, &body)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Відкрити AI Dock", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Вийти", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("AI Dock")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Повторний запуск (зокрема із захованим у трей вікном) показує вже відкритий застосунок.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::Builder::new().arg(HIDDEN).build())
        .invoke_handler(tauri::generate_handler![
            dock_roots,
            dock_add_folder,
            dock_remove_folder,
            dock_scan,
            dock_hash,
            dock_trash,
            dock_reveal,
            dock_autostart,
            dock_set_autostart,
            dock_sharing,
            dock_set_sharing,
            dock_answer
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let roots: Vec<PathBuf> = config(&handle)
                .ok()
                .and_then(|p| std::fs::read(p).ok())
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            roots.iter().for_each(|r| allow(&handle, r));
            app.manage(Roots(Mutex::new(roots)));
            tray(app)?;
            agent::watch(handle.clone());
            if !std::env::args().any(|a| a == HIDDEN) {
                show(&handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running AI Dock");
}
