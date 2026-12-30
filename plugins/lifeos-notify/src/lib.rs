//! Android notification shade for LifeOS apps (Workspace W7): an ongoing timer with a system
//! chronometer, one current task at a time with a morning plan, agent replies with inline reply, a quick-capture notification
//! and task reminders on `AlarmManager`.
//!
//! On Android every command is the Kotlin class `NotifyPlugin`. Actions taken in the shade are
//! appended by Kotlin to a queue file in app-private storage; JS reads it with `drain`, applies
//! the actions through its normal commands and removes them with `ack`. While the app process
//! is alive the plugin also emits the data-less `action` event (`register_listener`).
//!
//! Elsewhere the same commands exist: `status` reports `supported: false`, `drain` returns no
//! lines and every other command fails with [`UNSUPPORTED`], so the JS API is the same.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// Error text of every command that does nothing outside Android.
pub const UNSUPPORTED: &str = "Notifications are not supported on this platform";

/// `status`: whether the shade exists, the POST_NOTIFICATIONS state and exact alarms.
/// `permission` is `granted`, `denied`, `prompt`, `prompt-with-rationale` or `unsupported`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub supported: bool,
    pub permission: String,
    pub exact_alarms: bool,
}

/// `drain`: raw queue lines (`{id, kind, payload, at}` JSON each), oldest first; JS parses them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Drained {
    pub lines: Vec<String>,
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-notify");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin,
    // which must also receive `register_listener` / `remove_listener`.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        desktop::status,
        desktop::request_permission,
        desktop::open_settings,
        desktop::configure,
        desktop::timer,
        desktop::schedule,
        desktop::agent_reply,
        desktop::quick,
        desktop::checkin,
        desktop::reminders,
        desktop::widget,
        desktop::widget_pin,
        desktop::drain,
        desktop::ack,
    ]);
    builder
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            mobile::init(_app, _api)?;
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::{Drained, Status};

    #[test]
    fn status_is_camel_case() {
        let s = Status {
            supported: false,
            permission: "unsupported".into(),
            exact_alarms: false,
        };
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({ "supported": false, "permission": "unsupported", "exactAlarms": false })
        );
    }

    #[test]
    fn drained_shape() {
        let d = Drained {
            lines: vec![r#"{"id":"a"}"#.into()],
        };
        assert_eq!(
            serde_json::to_value(&d).unwrap(),
            serde_json::json!({ "lines": ["{\"id\":\"a\"}"] })
        );
    }
}
