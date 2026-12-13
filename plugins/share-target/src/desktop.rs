//! Desktop: no system share sheet reaches the app, so the commands keep the JS API without effect.

use crate::SharePayload;

/// Nothing is ever pending outside Android: JS receives `null`.
#[tauri::command]
pub fn take() -> Option<SharePayload> {
    None
}

/// Nothing to close or hide outside Android.
#[tauri::command]
pub fn finish() {}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_commands_are_noops() {
        assert_eq!(super::take(), None);
        assert_eq!(
            serde_json::to_value(super::take()).unwrap(),
            serde_json::Value::Null
        );
        super::finish();
    }
}
