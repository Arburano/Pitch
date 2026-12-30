//! Нативне ядро Workspace: локальна SQLite (`workspace.sqlite` в app data dir), тека нотаток
//! (`notes_dir.rs`, fs-scope лише на неї) і ключ Gemini у системному сховищі (`secrets.rs`).
//! Фронтенд кличе команди й плагіни лише з `apps/workspace/src/platform/`.
//! Сповіщення в шторці Android — плагін `plugins/lifeos-notify` (W7, рішення 11 у PLAN.md).
//! Спільна тека LifeOS на Android — плагін `plugins/lifeos-files` (W8c2, рішення 15 у PLAN.md).
//! Блокування застосунків на час задачі — плагін `plugins/lifeos-focus` (W8k).
//! Використання застосунків на Android — плагін `plugins/lifeos-usage` (W8j, рішення 17).
//! Нове в Archive — плагін `plugins/lifeos-archive`.

mod connectors;
mod db;
mod dock;
mod notes_dir;
mod secrets;
mod widget;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Другий запуск на ПК (коли головне вікно сховане за віджетом) показує вже відкритий Pitch,
    // а не стартує другий процес з тією самою базою. Плагін — першим.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            widget::show_main(app)
        }))
        .on_window_event(widget::on_window_event)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    builder
        // Читання й запис нотаток; scope — лише тека нотаток (notes_dir.rs дозволяє її під час роботи).
        .plugin(tauri_plugin_fs::init())
        // Gemini без CORS; хост у capabilities — лише generativelanguage.googleapis.com.
        .plugin(tauri_plugin_http::init())
        // Вибір теки нотаток на ПК.
        .plugin(tauri_plugin_dialog::init())
        // Шторка сповіщень Android: таймер, «Сьогодні», агент, швидкий запис, нагадування.
        // На ПК status() каже supported: false — лишаються тости в застосунку.
        .plugin(tauri_plugin_lifeos_notify::init())
        // Android: спільна тека LifeOS (SAF) для нотаток і Задачі.md — переживає видалення
        // застосунку. На ПК status() каже supported: false.
        .plugin(tauri_plugin_lifeos_files::init())
        // Android: які застосунки й коли були на екрані — для «Звіту дня»; дані лишаються в
        // локальній базі. На ПК status() каже supported: false.
        .plugin(tauri_plugin_lifeos_usage::init())
        // Android: екран із поточною задачею замість застосунків, які вибрав власник; типово
        // вимкнено. На ПК status() каже supported: false.
        .plugin(tauri_plugin_lifeos_focus::init())
        // Що нового в Archive (кількість і останній запис), лише читання, для «З інших додатків».
        .plugin(tauri_plugin_lifeos_archive::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(db::Db::open(&dir.join("workspace.sqlite"))?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_execute,
            db::db_batch,
            notes_dir::notes_default_dir,
            notes_dir::notes_allow_dir,
            connectors::connectors_list,
            connectors::connectors_save,
            connectors::connectors_remove,
            connectors::connector_tools,
            connectors::connector_call,
            dock::dock_search,
            secrets::secret_get,
            secrets::secret_set,
            widget::widget_open,
            widget::widget_show_main
        ])
        .run(tauri::generate_context!())
        .expect("error while running Workspace");
}
