// Every command the Kotlin class `NotifyPlugin` answers. `register_listener` / `remove_listener`
// are inherited by every Kotlin plugin and back the data-less `action` event.
const COMMANDS: &[&str] = &[
    "status",
    "request_permission",
    "open_settings",
    "configure",
    "timer",
    "schedule",
    "agent_reply",
    "quick",
    "checkin",
    "reminders",
    "widget",
    "widget_pin",
    "drain",
    "ack",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
