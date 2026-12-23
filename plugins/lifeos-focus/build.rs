// Every command the Kotlin class `FocusPlugin` answers (`open_settings` → `openSettings`).
const COMMANDS: &[&str] = &["status", "configure", "apps", "open_settings", "stats"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
