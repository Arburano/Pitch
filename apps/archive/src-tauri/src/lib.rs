//! Нативне ядро Archive: доступ до теки `Inbox/`, секрети, HTTP для обробки записів,
//! Share-перехоплювач на Android (плагін `share-target`), yt-dlp (плагін `lifeos-ytdlp`).

mod backup;
mod inbox;
mod secrets;

use tauri::Manager;
use tauri_plugin_fs::FsExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Читання й запис `Inbox/`; статичний scope у capabilities/default.json, обрана тека — `allow_inbox`.
        .plugin(tauri_plugin_fs::init())
        // Сторінки за посиланнями записів, Gemini, Keenable, Telegram-бот — без CORS; хости в capabilities.
        .plugin(tauri_plugin_http::init())
        // Вибір теки архіву в налаштуваннях.
        .plugin(tauri_plugin_dialog::init())
        // «Отримати ключ» відкриває сторінку сервісу в браузері; адреси в capabilities.
        .plugin(tauri_plugin_opener::init())
        // Android Share: команди take / finish і подія share-received; на ПК take дає null.
        .plugin(tauri_plugin_share_target::init())
        // Відео й аудіо за посиланнями: yt-dlp пише лише в <Inbox>/.cache/staging.
        .plugin(tauri_plugin_lifeos_ytdlp::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(secrets::Secrets::new(dir.join("secrets.json")));
            // Дозволені теки для zip-копій: типові $DOCUMENT/ShareArchive/{Inbox,Backups} + обрані.
            let share_archive = app
                .path()
                .document_dir()
                .ok()
                .map(|d| d.join("ShareArchive"));
            app.manage(backup::Allowed::new(share_archive));
            // Файли з Share плагін копіює в <cache>/shared/<час>/; Vault.createItem читає їх
            // звідти в media/ запису. Теки може ще не бути — її створює плагін під час take.
            if let Ok(cache) = app.path().app_cache_dir() {
                app.fs_scope().allow_directory(cache.join("shared"), true)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            inbox::allow_inbox,
            inbox::inbox_sha256,
            backup::allow_backup_dir,
            backup::backup_write_zip,
            backup::backup_list_zip,
            backup::backup_extract_zip,
            backup::backup_delete,
            backup::backup_list_dir,
            secrets::secret_get,
            secrets::secret_set
        ])
        .run(tauri::generate_context!())
        .expect("error while running Archive");
}
