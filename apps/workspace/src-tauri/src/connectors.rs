//! Конектори до інших програм: MCP (HTTP або локальний процес) і CLI.
//!
//! Налаштування — `<app data>/connectors.json` лише на цьому пристрої: вони не синхронізуються, щоб
//! з іншого пристрою не можна було підкинути програму на запуск. Нову програму чи адресу, а також
//! дозвіл «без підтвердження» власник підтверджує в системному вікні. Токени — у системному
//! сховищі й назад у фронтенд не повертаються. Програми запускаються без оболонки.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_http::reqwest;

use crate::secrets;

const TIMEOUT: Duration = Duration::from_secs(60);
/// Найбільша відповідь програми чи сервера.
const MAX_BYTES: u64 = 1_000_000;
const PROTOCOL: &str = "2025-06-18";

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Connector {
    id: String,
    name: String,
    kind: String,
    url: String,
    command: String,
    args: Vec<String>,
    auto: Vec<String>,
    has_token: bool,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("connectors.json"))
}

fn load(app: &AppHandle) -> Result<Vec<Connector>, String> {
    match std::fs::read_to_string(file(app)?) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("connectors.json: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn store(app: &AppHandle, list: &[Connector]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    std::fs::write(file(app)?, text).map_err(|e| e.to_string())
}

fn token_key(id: &str) -> String {
    format!("connector.{id}")
}

fn check(c: &Connector) -> Result<(), String> {
    if c.name.trim().is_empty() || c.name.len() > 120 {
        return Err("name is required".into());
    }
    match c.kind.as_str() {
        "mcp-http" => {
            let url = reqwest::Url::parse(&c.url).map_err(|_| "bad address".to_string())?;
            let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
            if url.scheme() == "https" || (url.scheme() == "http" && local) {
                Ok(())
            } else {
                Err("the address must start with https://".into())
            }
        }
        "mcp-stdio" | "cli" => {
            if cfg!(any(target_os = "android", target_os = "ios")) {
                Err("programs can be connected only on a computer".into())
            } else if c.command.trim().is_empty() {
                Err("program is required".into())
            } else {
                Ok(())
            }
        }
        _ => Err("unknown connector kind".into()),
    }
}

/// Те, що власник має побачити перед дозволом.
fn describe(c: &Connector) -> String {
    let target = if c.kind == "mcp-http" {
        c.url.clone()
    } else {
        std::iter::once(&c.command)
            .chain(&c.args)
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let auto = if c.auto.is_empty() {
        "—".to_string()
    } else {
        c.auto.join(", ")
    };
    format!(
        "{}\n\n{target}\n\nБез підтвердження / no confirmation: {auto}",
        c.name
    )
}

#[tauri::command]
pub fn connectors_list(app: AppHandle) -> Result<Vec<Connector>, String> {
    load(&app)
}

#[tauri::command]
pub async fn connectors_save(
    app: AppHandle,
    mut connector: Connector,
    token: Option<String>,
) -> Result<Connector, String> {
    check(&connector)?;
    let mut list = load(&app)?;
    let old = list.iter().find(|c| c.id == connector.id).cloned();
    if old.is_none() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos();
        connector.id = format!("c{nanos:x}");
    }
    let moved = old.as_ref().is_none_or(|o| {
        o.kind != connector.kind
            || o.url != connector.url
            || o.command != connector.command
            || o.args != connector.args
    });
    let widened = old
        .as_ref()
        .is_none_or(|o| connector.auto.iter().any(|t| !o.auto.contains(t)));
    if moved || (widened && !connector.auto.is_empty()) {
        let handle = app.clone();
        let text = describe(&connector);
        let allowed = tauri::async_runtime::spawn_blocking(move || {
            handle
                .dialog()
                .message(text)
                .title("Pitch: дозволити конектор? / allow connector?")
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "Дозволити / Allow".into(),
                    "Скасувати / Cancel".into(),
                ))
                .blocking_show()
        })
        .await
        .map_err(|e| e.to_string())?;
        if !allowed {
            return Err("not allowed".into());
        }
    }
    let key = token_key(&connector.id);
    connector.has_token = old.as_ref().is_some_and(|o| o.has_token);
    match token.as_deref() {
        Some("") => {
            secrets::set(&key, None)?;
            connector.has_token = false;
        }
        Some(value) => {
            secrets::set(&key, Some(value))?;
            connector.has_token = true;
        }
        // Нова адреса без нового токена: старий туди не відправляємо.
        None if moved && connector.has_token => {
            secrets::set(&key, None)?;
            connector.has_token = false;
        }
        None => {}
    }
    list.retain(|c| c.id != connector.id);
    list.push(connector.clone());
    store(&app, &list)?;
    Ok(connector)
}

#[tauri::command]
pub fn connectors_remove(app: AppHandle, id: String) -> Result<(), String> {
    let mut list = load(&app)?;
    if list.iter().any(|c| c.id == id && c.has_token) {
        secrets::set(&token_key(&id), None)?;
    }
    list.retain(|c| c.id != id);
    store(&app, &list)
}

fn find(app: &AppHandle, id: &str) -> Result<Connector, String> {
    let c = load(app)?
        .into_iter()
        .find(|c| c.id == id)
        .ok_or("no such connector")?;
    check(&c)?;
    Ok(c)
}

#[tauri::command]
pub async fn connector_tools(app: AppHandle, id: String) -> Result<Value, String> {
    let c = find(&app, &id)?;
    if c.kind == "cli" {
        return Ok(json!([{
            "name": "run",
            "description": format!("Run `{}` with extra arguments", c.command),
            "inputSchema": { "type": "object", "properties": { "args": { "type": "array", "items": { "type": "string" } } } },
        }]));
    }
    let result = mcp(&c, "tools/list", json!({})).await?;
    Ok(result.get("tools").cloned().unwrap_or_else(|| json!([])))
}

#[tauri::command]
pub async fn connector_call(
    app: AppHandle,
    id: String,
    tool: String,
    args: Value,
) -> Result<String, String> {
    let c = find(&app, &id)?;
    if c.kind == "cli" {
        let extra = args
            .get("args")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .map(|v| v.as_str().map(str::to_string))
                    .collect::<Option<Vec<_>>>()
                    .ok_or("args must be strings")
            })
            .transpose()?
            .unwrap_or_default();
        return tauri::async_runtime::spawn_blocking(move || cli(&c, &extra))
            .await
            .map_err(|e| e.to_string())?;
    }
    let result = mcp(&c, "tools/call", json!({ "name": tool, "arguments": args })).await?;
    let text = result
        .get("content")
        .and_then(Value::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| result.to_string());
    if result.get("isError").and_then(Value::as_bool) == Some(true) {
        Err(text)
    } else {
        Ok(text)
    }
}

/// Програма без оболонки. На Windows `npx` та подібні — це `.cmd`.
fn command(c: &Connector, extra: &[String]) -> Result<std::process::Child, String> {
    let spawn = |program: &str| {
        let mut cmd = Command::new(program);
        cmd.args(&c.args)
            .args(extra)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd.spawn()
    };
    let first = spawn(&c.command);
    #[cfg(target_os = "windows")]
    let first = first.or_else(|_| spawn(&format!("{}.cmd", c.command)));
    first.map_err(|e| format!("cannot start {}: {e}", c.command))
}

fn drain(source: impl Read + Send + 'static) -> mpsc::Receiver<String> {
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = source.take(MAX_BYTES).read_to_end(&mut bytes);
        let _ = send.send(String::from_utf8_lossy(&bytes).into_owned());
    });
    receive
}

fn cli(c: &Connector, extra: &[String]) -> Result<String, String> {
    let mut child = command(c, extra)?;
    drop(child.stdin.take());
    let out = drain(child.stdout.take().ok_or("no stdout")?);
    let err = drain(child.stderr.take().ok_or("no stderr")?);
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if started.elapsed() > TIMEOUT {
            let _ = child.kill();
            return Err("the program did not finish in time".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let wait = Duration::from_secs(2);
    let text = out.recv_timeout(wait).unwrap_or_default();
    if status.success() {
        Ok(text)
    } else {
        let error = err.recv_timeout(wait).unwrap_or_default();
        Err(format!("exit {status}: {error}{text}"))
    }
}

fn initialize() -> Value {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": PROTOCOL,
        "capabilities": {},
        "clientInfo": { "name": "pitch", "version": env!("CARGO_PKG_VERSION") },
    }})
}

fn ready() -> Value {
    json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })
}

fn outcome(reply: Value) -> Result<Value, String> {
    if let Some(e) = reply.get("error") {
        return Err(e
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("server error")
            .to_string());
    }
    Ok(reply.get("result").cloned().unwrap_or(Value::Null))
}

/// Один запит до MCP-сервера: initialize → запит (для процесу — запуск і зупинка).
async fn mcp(c: &Connector, method: &str, params: Value) -> Result<Value, String> {
    let request = json!({ "jsonrpc": "2.0", "id": 2, "method": method, "params": params });
    if c.kind == "mcp-stdio" {
        let c = c.clone();
        return tauri::async_runtime::spawn_blocking(move || stdio(&c, request))
            .await
            .map_err(|e| e.to_string())?;
    }
    let token = if c.has_token {
        secrets::get(&token_key(&c.id))?
    } else {
        None
    };
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        // Без переадресацій: токен не піде на чужу адресу.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let mut session: Option<String> = None;
    let mut reply = Value::Null;
    for message in [initialize(), ready(), request] {
        let wanted = message.get("id").and_then(Value::as_u64);
        let mut http = client
            .post(&c.url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .header("mcp-protocol-version", PROTOCOL)
            .body(message.to_string());
        if let Some(token) = &token {
            http = http.header("authorization", format!("Bearer {token}"));
        }
        if let Some(id) = &session {
            http = http.header("mcp-session-id", id);
        }
        let mut response = http.send().await.map_err(|e| e.to_string())?;
        if !response.status().is_success() {
            return Err(format!("server answered {}", response.status()));
        }
        if let Some(id) = response.headers().get("mcp-session-id") {
            session = id.to_str().ok().map(str::to_string);
        }
        let Some(wanted) = wanted else { continue };
        let sse = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("text/event-stream"));
        let mut body = Vec::new();
        let found = loop {
            let chunk = response.chunk().await.map_err(|e| e.to_string())?;
            let done = chunk.is_none();
            body.extend_from_slice(&chunk.unwrap_or_default());
            if body.len() as u64 > MAX_BYTES {
                return Err("the answer is too large".into());
            }
            let text = String::from_utf8_lossy(&body);
            let found = if sse {
                text.lines()
                    .filter_map(|l| l.strip_prefix("data:"))
                    .filter_map(|d| serde_json::from_str::<Value>(d.trim()).ok())
                    .find(|v| v.get("id").and_then(Value::as_u64) == Some(wanted))
            } else if done {
                serde_json::from_str(&text).ok()
            } else {
                None
            };
            if found.is_some() || done {
                break found;
            }
        };
        reply = found.ok_or("no answer from the server")?;
        if wanted == 1 {
            outcome(reply.clone())?;
        }
    }
    outcome(reply)
}

fn stdio(c: &Connector, request: Value) -> Result<Value, String> {
    let mut child = command(c, &[])?;
    let mut input = child.stdin.take().ok_or("no stdin")?;
    let output = child.stdout.take().ok_or("no stdout")?;
    // stderr вичитуємо, щоб балакучий сервер не завис на повній трубі.
    let _ = drain(child.stderr.take().ok_or("no stderr")?);
    let (send, lines) = mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(output.take(MAX_BYTES * 4)).lines() {
            let Ok(line) = line else { break };
            if send.send(line).is_err() {
                break;
            }
        }
    });
    let started = Instant::now();
    let mut exchange = || -> Result<Value, String> {
        let mut reply = Value::Null;
        for message in [initialize(), ready(), request.clone()] {
            writeln!(input, "{message}").map_err(|e| e.to_string())?;
            let Some(wanted) = message.get("id").and_then(Value::as_u64) else {
                continue;
            };
            reply = loop {
                let left = TIMEOUT.saturating_sub(started.elapsed());
                let line = lines
                    .recv_timeout(left)
                    .map_err(|_| "no answer from the program".to_string())?;
                match serde_json::from_str::<Value>(&line) {
                    Ok(v) if v.get("id").and_then(Value::as_u64) == Some(wanted) => break v,
                    _ => continue,
                }
            };
            if wanted == 1 {
                outcome(reply.clone())?;
            }
        }
        outcome(reply)
    };
    let result = exchange();
    let _ = child.kill();
    let _ = child.wait();
    result
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn sh(script: &str, kind: &str) -> Connector {
        Connector {
            name: "t".into(),
            kind: kind.into(),
            command: "sh".into(),
            args: vec!["-c".into(), script.into(), "sh".into()],
            ..Connector::default()
        }
    }

    #[test]
    fn cli_passes_arguments_without_a_shell() {
        let out = cli(&sh("printf '%s' \"$1\"", "cli"), &["a; echo b".into()]).unwrap();
        assert_eq!(out, "a; echo b");
    }

    #[test]
    fn stdio_mcp_answers_the_request() {
        let script = r#"read a; echo '{"jsonrpc":"2.0","id":1,"result":{}}'; read b; read c; echo '{"jsonrpc":"2.0","id":2,"result":{"tools":[]}}'"#;
        let request = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" });
        let result = stdio(&sh(script, "mcp-stdio"), request).unwrap();
        assert_eq!(result, json!({ "tools": [] }));
    }

    #[test]
    fn plain_http_is_refused_except_localhost() {
        let mut c = Connector {
            name: "t".into(),
            kind: "mcp-http".into(),
            url: "http://example.com/mcp".into(),
            ..Connector::default()
        };
        assert!(check(&c).is_err());
        c.url = "http://127.0.0.1:3000/mcp".into();
        assert!(check(&c).is_ok());
    }
}
