//! App usage on Android (Workspace W8j): which app was on the foreground and when, read from
//! `UsageStatsManager` after the owner turns on "Usage access" for this app in system settings.
//! The data is private: the plugin only returns it to the app, which keeps it on the device.
//!
//! On Android every command is the Kotlin class `UsagePlugin`. Elsewhere `status` reports
//! `supported: false` and the other commands return empty results instead of failing.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// `status`: whether the platform reports app usage and whether the owner granted access.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Status {
    pub supported: bool,
    pub granted: bool,
}

/// One stretch of time an app was on the foreground (ms UTC).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub pkg: String,
    pub label: String,
    pub start_ms: i64,
    pub end_ms: i64,
}

/// `sessions`: `from_ms..to_ms` is the range the answer really covers (equal — nothing is known).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sessions {
    pub from_ms: i64,
    pub to_ms: i64,
    pub sessions: Vec<Session>,
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("lifeos-usage");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        desktop::status,
        desktop::open_settings,
        desktop::sessions,
        desktop::icons,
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
    use super::{Session, Sessions};

    #[test]
    fn sessions_shape() {
        let s = Sessions {
            from_ms: 1,
            to_ms: 9,
            sessions: vec![Session {
                pkg: "org.example".into(),
                label: "Example".into(),
                start_ms: 2,
                end_ms: 5,
            }],
        };
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({
                "fromMs": 1,
                "toMs": 9,
                "sessions": [{ "pkg": "org.example", "label": "Example", "startMs": 2, "endMs": 5 }]
            })
        );
    }
}
