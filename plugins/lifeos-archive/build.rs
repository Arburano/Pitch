// Every command the Kotlin class `ArchivePlugin` answers.
const COMMANDS: &[&str] = &["recent"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
