//! Нативне ядро Finance: локальна SQLite (`finance.sqlite` в app data dir). Фронтенд кличе
//! команди лише з `apps/finance/src/platform/tauri.ts`. Ринкові дані (F8) — `tauri-plugin-http`
//! зі scope лише на хости НБУ, Yahoo Finance і CoinGecko (capabilities/default.json); синхронізація
//! — F9. Нагадування про підписки в шторці Android — плагін `plugins/lifeos-notify` (F7).

mod db;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Нагадування про підписки (AlarmManager). На ПК status() каже supported: false —
        // лишається банер у застосунку.
        .plugin(tauri_plugin_lifeos_notify::init())
        // Котирування й курси валют (fetch з Rust: без CORS, scope — у capabilities).
        .plugin(tauri_plugin_http::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(db::Db::open(&dir.join("finance.sqlite"))?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db::db_execute, db::db_batch])
        .run(tauri::generate_context!())
        .expect("error while running Finance");
}
