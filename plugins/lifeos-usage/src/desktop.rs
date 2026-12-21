//! Desktop: app usage is not collected. Every command answers with "nothing", none fails, so the
//! JS API is the same everywhere.

use std::collections::HashMap;

use serde::Serialize;

use crate::{Sessions, Status};

/// `open_settings`: whether a system screen was opened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Opened {
    pub opened: bool,
}

/// `icons`: package → `data:image/png;base64,…`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Icons {
    pub icons: HashMap<String, String>,
}

#[tauri::command]
pub fn status() -> Status {
    Status {
        supported: false,
        granted: false,
    }
}

#[tauri::command]
pub fn open_settings() -> Opened {
    Opened { opened: false }
}

#[tauri::command]
pub fn sessions(from_ms: i64) -> Sessions {
    Sessions {
        from_ms,
        to_ms: from_ms,
        sessions: vec![],
    }
}

#[tauri::command]
pub fn icons() -> Icons {
    Icons {
        icons: HashMap::new(),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_answers_with_nothing() {
        assert_eq!(
            serde_json::to_value(super::status()).unwrap(),
            serde_json::json!({ "supported": false, "granted": false })
        );
        assert!(!super::open_settings().opened);
        let s = super::sessions(5);
        assert!(s.sessions.is_empty());
        assert_eq!((s.from_ms, s.to_ms), (5, 5));
        assert!(super::icons().icons.is_empty());
    }
}
