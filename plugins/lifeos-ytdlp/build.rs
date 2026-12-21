const COMMANDS: &[&str] = &[
    "status",
    "version",
    "update",
    "run",
    "cancel",
    "is_metered",
    "pick",
    "reset_path",
    "configure",
    "request_permission",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
