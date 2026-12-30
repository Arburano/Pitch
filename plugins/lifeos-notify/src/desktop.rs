//! Desktop: no notification shade yet (tray comes later). `status` and `drain` answer, the rest
//! fail with `UNSUPPORTED`; the app keeps its in-app toasts.

use crate::{Drained, Status, UNSUPPORTED};

type Unsupported = Result<(), String>;

fn unsupported() -> Unsupported {
    Err(UNSUPPORTED.into())
}

#[tauri::command]
pub fn status() -> Status {
    Status {
        supported: false,
        permission: "unsupported".into(),
        exact_alarms: false,
    }
}

/// Nothing is ever queued outside Android.
#[tauri::command]
pub fn drain() -> Drained {
    Drained { lines: vec![] }
}

#[tauri::command]
pub fn request_permission() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn open_settings() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn configure() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn timer() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn schedule() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn agent_reply() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn widget() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn widget_pin() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn quick() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn checkin() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn reminders() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn ack() -> Unsupported {
    unsupported()
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_reports_unsupported() {
        let s = super::status();
        assert!(!s.supported);
        assert_eq!(s.permission, "unsupported");
        assert!(super::drain().lines.is_empty());
        assert_eq!(super::timer(), Err(crate::UNSUPPORTED.to_string()));
        assert_eq!(super::ack(), Err(crate::UNSUPPORTED.to_string()));
    }
}
