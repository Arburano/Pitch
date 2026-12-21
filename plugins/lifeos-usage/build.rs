// Every command the Kotlin class `UsagePlugin` answers (`open_settings` → `openSettings`).
const COMMANDS: &[&str] = &["status", "open_settings", "sessions", "icons"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
