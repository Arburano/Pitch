//! Нативне ядро Sport: локальна SQLite (`sport.sqlite` в app data dir) і збереження файлів.
//! Фронтенд кличе команди лише з `apps/sport/src/platform/tauri.ts`. Таймер відпочинку й
//! «тренування триває» в шторці Android — плагін `plugins/lifeos-notify` (S10, команда `timer`:
//! точний будильник на кінець відпочинку). Мережа — лише синхронізація з
//! власним конектором Google Apps Script (plugin-http), ключ — у системному сховищі (secrets.rs).

mod db;
mod files;
mod secrets;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Відпочинок і тренування в шторці (AlarmManager). На ПК status() каже supported: false —
        // лишається сигнал у вікні застосунку.
        .plugin(tauri_plugin_lifeos_notify::init())
        // Збереження шаблону/плану: діалог і файл кличе лише Rust (files.rs), фронтенду дозволів немає.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        // Конектор синхронізації (scope — лише хости Google Apps Script у capabilities).
        .plugin(tauri_plugin_http::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(db::Db::open(&dir.join("sport.sqlite"))?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_execute,
            db::db_batch,
            secrets::secret_get,
            secrets::secret_set,
            files::export_save
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sport");
}
