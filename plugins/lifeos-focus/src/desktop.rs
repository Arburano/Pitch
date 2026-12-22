//! Desktop: no window over apps. Every command answers with "nothing", none fails, so the JS API is
//! the same everywhere.

use serde::Serialize;

use crate::Status;

/// `open_settings`: whether a system screen was opened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Opened {
    pub opened: bool,
}

/// `apps`: applications that can be chosen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Apps {
    pub apps: Vec<()>,
}

/// `stats`: how often the window came up on a day and when it was closed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Stats {
    pub shows: Vec<()>,
    pub closes: Vec<()>,
}

#[tauri::command]
pub fn status() -> Status {
    Status {
        supported: false,
        usage: false,
        overlay: false,
        exact: false,
        running: false,
        active: None,
    }
}

#[tauri::command]
pub fn configure() {}

#[tauri::command]
pub fn apps() -> Apps {
    Apps { apps: vec![] }
}

#[tauri::command]
pub fn open_settings() -> Opened {
    Opened { opened: false }
}

#[tauri::command]
pub fn stats() -> Stats {
    Stats {
        shows: vec![],
        closes: vec![],
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_answers_with_nothing() {
        assert_eq!(
            serde_json::to_value(super::status()).unwrap(),
            serde_json::json!({
                "supported": false, "usage": false, "overlay": false, "exact": false,
                "running": false, "active": null
            })
        );
        assert!(!super::open_settings().opened);
        assert!(super::apps().apps.is_empty());
        assert!(super::stats().closes.is_empty());
    }
}
