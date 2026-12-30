//! Вікно-віджет «Далі за розпорядком» на робочому столі (ПК): маленьке, поверх інших вікон.
//! Поки віджет відкритий, закриття головного вікна лише ховає його; «Відкрити Pitch» у віджеті
//! повертає. На Android замість вікна — віджет головного екрана (plugins/lifeos-notify).

/// Відкрити віджет (або підняти вже відкритий). `async`: створення вікна в синхронній команді
/// на Windows зависає.
#[tauri::command]
pub async fn widget_open(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
        if let Some(w) = app.get_webview_window("widget") {
            return w.set_focus().map_err(|e| e.to_string());
        }
        WebviewWindowBuilder::new(&app, "widget", WebviewUrl::App("index.html".into()))
            .title("Pitch")
            .inner_size(320.0, 260.0)
            .min_inner_size(240.0, 160.0)
            .always_on_top(true)
            .initialization_script("window.__PITCH_WIDGET__ = true;")
            .build()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err("Desktop widget is not available on this platform".into())
    }
}

/// Показати головне вікно (кнопка віджета й другий запуск застосунку).
#[tauri::command]
pub fn widget_show_main(app: tauri::AppHandle) -> Result<(), String> {
    show_main(&app);
    Ok(())
}

pub fn show_main(app: &tauri::AppHandle) {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }
    #[cfg(not(desktop))]
    let _ = app;
}

/// Головне вікно закривають, а віджет відкритий — ховаємо; закрили віджет при схованому
/// головному — виходимо.
#[cfg(desktop)]
pub fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    use tauri::Manager;
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
            if app.get_webview_window("widget").is_some() {
                api.prevent_close();
                let _ = window.hide();
            }
        }
        tauri::WindowEvent::Destroyed if window.label() == "widget" => {
            let hidden = app
                .get_webview_window("main")
                .is_some_and(|w| !w.is_visible().unwrap_or(true));
            if hidden {
                app.exit(0);
            }
        }
        _ => {}
    }
}
