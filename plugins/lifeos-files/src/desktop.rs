//! Desktop: no shared trees — the app uses an ordinary folder through `tauri-plugin-fs`.
//! `status` answers, the rest fail with `UNSUPPORTED` so the JS API is the same everywhere.

use crate::{Status, UNSUPPORTED};

type Unsupported = Result<(), String>;

fn unsupported() -> Unsupported {
    Err(UNSUPPORTED.into())
}

#[tauri::command]
pub fn status() -> Status {
    Status {
        supported: false,
        trees: vec![],
    }
}

#[tauri::command]
pub fn pick() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn release() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn list() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn read() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn write() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn rename() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn remove() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn mkdir() -> Unsupported {
    unsupported()
}

#[tauri::command]
pub fn stat() -> Unsupported {
    unsupported()
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_reports_unsupported() {
        let s = super::status();
        assert!(!s.supported);
        assert!(s.trees.is_empty());
        assert_eq!(super::pick(), Err(crate::UNSUPPORTED.to_string()));
        assert_eq!(super::read(), Err(crate::UNSUPPORTED.to_string()));
    }
}
