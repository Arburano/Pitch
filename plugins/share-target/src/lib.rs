//! Share target for Tauri v2 apps: receives Android `ACTION_SEND` / `ACTION_SEND_MULTIPLE`.
//!
//! JS calls `plugin:share-target|take` (`SharePayload | null`) and `plugin:share-target|finish`,
//! and listens for the data-less `share-received` event (`register_listener`). On Android all of
//! it is the Kotlin class `ShareTargetPlugin`; elsewhere `take` resolves `null` and `finish` is a
//! no-op, so the JS API is the same on every platform.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

/// A file copied out of a `content://` URI into `cache/shared/<time>/<index>-<name>`.
/// Nullable fields are serialized as `null`, never omitted (same shape as the Kotlin side).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SharedFile {
    pub path: String,
    pub name: String,
    pub mime: Option<String>,
    pub size: Option<u64>,
}

/// What one share delivers: `EXTRA_TEXT`, `EXTRA_SUBJECT` and the copied streams.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SharePayload {
    pub text: Option<String>,
    pub subject: Option<String>,
    pub files: Vec<SharedFile>,
}

/// Registers the plugin. On Android the commands go to Kotlin; on desktop to the no-ops in `desktop`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    let builder = Builder::new("share-target");
    // Only desktop has Rust commands: on mobile an unhandled call is forwarded to Kotlin,
    // which must also receive `register_listener` / `remove_listener`.
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![desktop::take, desktop::finish]);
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
    use super::SharePayload;
    use serde_json::Value;

    fn fixture() -> Value {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../docs/port/fixtures/share-target.json"
        );
        let text =
            std::fs::read_to_string(path).expect("fixture docs/port/fixtures/share-target.json");
        serde_json::from_str(&text).expect("valid fixture JSON")
    }

    /// Every `expected.payload` of the fixture survives a round trip with the same JSON shape:
    /// nullable fields stay present as `null`.
    #[test]
    fn payload_shape_matches_fixture() {
        let cases = fixture()["cases"].as_array().expect("cases").clone();
        let mut checked = 0;
        for case in cases {
            let Some(expected) = case["expected"].get("payload") else {
                continue;
            };
            let payload: SharePayload = serde_json::from_value(expected.clone())
                .unwrap_or_else(|e| panic!("{}: {e}", case["name"]));
            assert_eq!(
                &serde_json::to_value(&payload).unwrap(),
                expected,
                "{}",
                case["name"]
            );
            checked += 1;
        }
        assert!(checked >= 10, "only {checked} payload cases in the fixture");
    }

    #[test]
    fn null_fields_are_serialized() {
        let payload = SharePayload {
            text: None,
            subject: None,
            files: vec![super::SharedFile {
                path: "/c/shared/1/0-a".into(),
                name: "a".into(),
                mime: None,
                size: None,
            }],
        };
        assert_eq!(
            serde_json::to_value(&payload).unwrap(),
            serde_json::json!({
                "text": null,
                "subject": null,
                "files": [{ "path": "/c/shared/1/0-a", "name": "a", "mime": null, "size": null }]
            })
        );
    }
}
