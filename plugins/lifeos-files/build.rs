// Every command the Kotlin class `FilesPlugin` answers. Paths are relative to the chosen tree.
const COMMANDS: &[&str] = &[
    "status", "pick", "release", "list", "read", "write", "rename", "remove", "mkdir", "stat",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
