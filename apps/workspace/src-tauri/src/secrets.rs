//! Секрети Workspace (ключі Gemini і, необовʼязково, Groq) — у системному сховищі ОС, а не у файлах:
//! Windows Credential Manager, Secret Service (Linux), Keychain (macOS), Android Keystore
//! (SharedPreferences, зашифровані ключем Keystore). Наступник `apps/app/src-tauri/src/secrets.rs`
//! з тим самим інтерфейсом (`secret_get` / `secret_set(key, null)`), див. docs/adr/0002 і
//! docs/workspace/PLAN.md, рішення 10.
//!
//! Значення ніколи не потрапляють у SQLite, теку нотаток, помилки чи логи. Сховище недоступне
//! (немає Secret Service на Linux тощо) — команда повертає помилку без значення, а фронтенд
//! тримає ключ лише в пам'яті до закриття застосунку.

use std::sync::{Arc, OnceLock};

use keyring_core::{CredentialStore, Entry, Error};

/// Ім'я «сервісу» в системному сховищі — ідентифікатор застосунку.
const SERVICE: &str = "app.lifeos.workspace";

/// Дозволені ключі (whitelist, а не довільні імена з фронтенду).
/// `gas.key` — ключ власного конектора синхронізації (Google Apps Script).
/// `groq.key` — необовʼязковий провайдер чату агента (W8a, безкоштовний тариф Groq).
const KEYS: &[&str] = &["gemini.key", "groq.key", "gas.key"];

fn check_key(key: &str) -> Result<(), String> {
    if KEYS.contains(&key) {
        Ok(())
    } else {
        Err("invalid secret key".into())
    }
}

/// Сховище ОС; відкривається один раз (на Android — після ініціалізації ndk-context Tauri).
fn store() -> Result<&'static Arc<CredentialStore>, String> {
    static STORE: OnceLock<Result<Arc<CredentialStore>, String>> = OnceLock::new();
    STORE
        .get_or_init(|| open_store().map_err(|e| describe(&e)))
        .as_ref()
        .map_err(Clone::clone)
}

#[cfg(target_os = "android")]
fn open_store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(android_native_keyring_store::Store::new()?)
}

#[cfg(target_os = "windows")]
fn open_store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(windows_native_keyring_store::Store::new()?)
}

#[cfg(target_os = "macos")]
fn open_store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(apple_native_keyring_store::keychain::Store::new()?)
}

#[cfg(all(
    unix,
    not(any(target_os = "macos", target_os = "ios", target_os = "android"))
))]
fn open_store() -> keyring_core::Result<Arc<CredentialStore>> {
    Ok(zbus_secret_service_keyring_store::Store::new()?)
}

#[cfg(not(any(unix, target_os = "windows")))]
fn open_store() -> keyring_core::Result<Arc<CredentialStore>> {
    Err(Error::NoDefaultStore)
}

/// Текст помилки без значень секретів: лише вид помилки (`Error` keyring-core значень не містить,
/// але платформні повідомлення не пропускаємо — достатньо категорії).
fn describe(e: &Error) -> String {
    let kind = match e {
        Error::NoEntry => "no entry",
        Error::NoStorageAccess(_) => "the system keychain is locked or not accessible",
        Error::PlatformFailure(_) => "the system keychain failed",
        Error::NoDefaultStore => "no system keychain on this platform",
        Error::NotSupportedByStore(_) => "not supported by the system keychain",
        _ => "the system keychain rejected the request",
    };
    format!("secret store: {kind}")
}

fn entry(key: &str) -> Result<Entry, String> {
    check_key(key)?;
    Entry::new_in_store(store()?, SERVICE, key).map_err(|e| describe(&e))
}

/// Токени конекторів (`connectors.rs`) читає й пише лише Rust.
pub(crate) fn get(key: &str) -> Result<Option<String>, String> {
    match entry(key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(describe(&e)),
    }
}

/// Токени конекторів (`connectors.rs`) читає й пише лише Rust.
pub(crate) fn set(key: &str, value: Option<&str>) -> Result<(), String> {
    let entry = entry(key)?;
    match value {
        Some(v) if !v.is_empty() => entry.set_password(v).map_err(|e| describe(&e)),
        _ => match entry.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(describe(&e)),
        },
    }
}

/// Сховище ОС може блокувати (D-Bus, JNI) — не на головному потоці.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "secret store: task failed".to_string())?
}

#[tauri::command]
pub async fn secret_get(key: String) -> Result<Option<String>, String> {
    blocking(move || get(&key)).await
}

#[tauri::command]
pub async fn secret_set(key: String, value: Option<String>) -> Result<(), String> {
    blocking(move || set(&key, value.as_deref())).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_keys() {
        assert!(check_key("gemini.key").is_ok());
        assert!(check_key("groq.key").is_ok());
        assert!(check_key("gas.key").is_ok());
        assert!(check_key("openai.key").is_err());
        assert!(check_key("").is_err());
        assert!(check_key("../gemini.key").is_err());
    }

    #[test]
    fn errors_do_not_echo_values() {
        let msg = describe(&Error::PlatformFailure("token AIza-secret".into()));
        assert!(!msg.contains("AIza"));
    }
}
