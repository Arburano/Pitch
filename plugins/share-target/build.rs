// `register_listener` / `remove_listener` are inherited by every Kotlin plugin and back `share-received`.
const COMMANDS: &[&str] = &["take", "finish", "register_listener", "remove_listener"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
