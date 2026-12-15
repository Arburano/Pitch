//! Локальна SQLite Workspace (`workspace.sqlite`). Копія `apps/finance/src-tauri/src/db.rs`
//! (docs/workspace/PLAN.md, рішення 10; Finance — рішення 8 у docs/finance/PLAN.md): `db_batch` —
//! SAVEPOINT, а не BEGIN, тож пакет працює і всередині транзакції фронтенду (`BEGIN … COMMIT`
//! через `db_execute`), і сам по собі.
//!
//! Одне з'єднання під м'ютексом: усі запити йдуть послідовно, а `db_batch` виконує
//! список запитів атомарно (рядок + запис у sync_outbox).
//! Фронтенд працює через Drizzle `sqlite-proxy`; формат відповіді — як цього очікує Drizzle:
//! рядки як масиви значень у порядку колонок.

use std::path::Path;
use std::sync::Mutex;

use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value as Json;

pub struct Db(Mutex<Connection>);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Method {
    Run,
    All,
    Get,
    Values,
}

#[derive(Debug, Deserialize)]
pub struct Query {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Json>,
    pub method: Method,
}

#[derive(Debug, Serialize)]
pub struct QueryResult {
    pub rows: Vec<Vec<Json>>,
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;
        Ok(Self(Mutex::new(conn)))
    }

    pub fn execute(&self, query: &Query) -> Result<QueryResult, String> {
        let conn = self.0.lock().map_err(|e| e.to_string())?;
        run_query(&conn, query)
    }

    pub fn batch(&self, queries: &[Query]) -> Result<Vec<QueryResult>, String> {
        let mut conn = self.0.lock().map_err(|e| e.to_string())?;
        // SAVEPOINT поза транзакцією — як BEGIN DEFERRED, усередині — вкладений відкат лише пакета.
        // Без commit Savepoint при drop робить ROLLBACK TO + RELEASE.
        let sp = conn.savepoint().map_err(|e| e.to_string())?;
        let mut results = Vec::with_capacity(queries.len());
        for q in queries {
            results.push(run_query(&sp, q)?);
        }
        sp.commit().map_err(|e| e.to_string())?;
        Ok(results)
    }
}

fn to_sql(value: &Json) -> Result<Value, String> {
    Ok(match value {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(i64::from(*b)),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::Integer(i),
            None => Value::Real(n.as_f64().ok_or("unsupported number")?),
        },
        Json::String(s) => Value::Text(s.clone()),
        Json::Array(_) | Json::Object(_) => {
            return Err("arrays/objects must be serialized to TEXT before binding".into())
        }
    })
}

fn to_json(value: ValueRef<'_>) -> Json {
    match value {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::from(i),
        ValueRef::Real(f) => Json::from(f),
        ValueRef::Text(t) => Json::from(String::from_utf8_lossy(t).into_owned()),
        // BLOB у даних Workspace не зберігаємо; віддаємо як масив байтів.
        ValueRef::Blob(b) => Json::from(b.to_vec()),
    }
}

fn run_query(conn: &Connection, q: &Query) -> Result<QueryResult, String> {
    let params = q.params.iter().map(to_sql).collect::<Result<Vec<_>, _>>()?;
    let mut stmt = conn.prepare_cached(&q.sql).map_err(|e| e.to_string())?;
    if matches!(q.method, Method::Run) {
        stmt.execute(params_from_iter(params))
            .map_err(|e| e.to_string())?;
        return Ok(QueryResult { rows: vec![] });
    }
    let columns = stmt.column_count();
    let mut rows = stmt
        .query(params_from_iter(params))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut values = Vec::with_capacity(columns);
        for i in 0..columns {
            values.push(to_json(row.get_ref(i).map_err(|e| e.to_string())?));
        }
        out.push(values);
        if matches!(q.method, Method::Get) {
            break;
        }
    }
    Ok(QueryResult { rows: out })
}

#[tauri::command]
pub fn db_execute(db: tauri::State<'_, Db>, query: Query) -> Result<QueryResult, String> {
    db.execute(&query)
}

#[tauri::command]
pub fn db_batch(db: tauri::State<'_, Db>, queries: Vec<Query>) -> Result<Vec<QueryResult>, String> {
    db.batch(&queries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(sql: &str, params: Vec<Json>, method: Method) -> Query {
        Query {
            sql: sql.into(),
            params,
            method,
        }
    }

    #[test]
    fn roundtrip_and_batch_rollback() {
        let dir = std::env::temp_dir().join(format!("workspace-db-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(&dir.join("t.sqlite")).unwrap();
        db.execute(&q(
            "CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, f REAL, b INTEGER)",
            vec![],
            Method::Run,
        ))
        .unwrap();
        db.execute(&q(
            "INSERT INTO t VALUES (?, ?, ?, ?)",
            vec![
                Json::from("a"),
                Json::from(1),
                Json::from(1.5),
                Json::from(true),
            ],
            Method::Run,
        ))
        .unwrap();
        let r = db
            .execute(&q("SELECT * FROM t", vec![], Method::All))
            .unwrap();
        assert_eq!(
            r.rows,
            vec![vec![
                Json::from("a"),
                Json::from(1),
                Json::from(1.5),
                Json::from(1)
            ]]
        );

        // друга вставка з дублем ключа валить усю транзакцію — перша теж не застосовується
        let err = db.batch(&[
            q("INSERT INTO t (id) VALUES ('b')", vec![], Method::Run),
            q("INSERT INTO t (id) VALUES ('a')", vec![], Method::Run),
        ]);
        assert!(err.is_err());
        let r = db
            .execute(&q("SELECT count(*) FROM t", vec![], Method::Get))
            .unwrap();
        assert_eq!(r.rows, vec![vec![Json::from(1)]]);

        // пакет усередині транзакції фронтенду: відкочується лише пакет, транзакція триває
        db.execute(&q("BEGIN IMMEDIATE", vec![], Method::Run))
            .unwrap();
        db.batch(&[q("INSERT INTO t (id) VALUES ('c')", vec![], Method::Run)])
            .unwrap();
        assert!(db
            .batch(&[
                q("INSERT INTO t (id) VALUES ('d')", vec![], Method::Run),
                q("INSERT INTO t (id) VALUES ('a')", vec![], Method::Run),
            ])
            .is_err());
        db.execute(&q("COMMIT", vec![], Method::Run)).unwrap();
        let r = db
            .execute(&q("SELECT id FROM t ORDER BY id", vec![], Method::All))
            .unwrap();
        assert_eq!(r.rows, vec![vec![Json::from("a")], vec![Json::from("c")]]);

        // FTS5 вбудований
        db.execute(&q(
            "CREATE VIRTUAL TABLE f USING fts5(x)",
            vec![],
            Method::Run,
        ))
        .unwrap();
        std::fs::remove_dir_all(&dir).ok();
    }
}
