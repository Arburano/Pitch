//! Нативне ядро Archive. Поки що лише доступ до теки `Inbox/` через `tauri-plugin-fs`;
//! Share-перехоплювач, yt-dlp і фонова черга з'являться як плагіни (docs/port/MAP.md, F1).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Читання й запис `Inbox/`; шляхи обмежені scope у capabilities/default.json.
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running Archive");
}
