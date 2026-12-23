import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";
import { httpTransport } from "@study/sync";
import { invoke } from "@tauri-apps/api/core";
import { type PluginFetch, pluginHttp } from "./http";
import type { FilesHost, FinancePlatform, OpenedSql, SecretKey, SecretsHost } from "./index";
import { createTauriNotify, type FinanceNotify } from "./notify";

/** SQLite у Rust (src-tauri/src/db.rs): одне з'єднання, `db_batch` — SAVEPOINT. */
const executor: SqlExecutor = {
  execute: (query: SqlQuery) => invoke<SqlResult>("db_execute", { query }),
  batch: (queries: SqlQuery[]) => invoke<SqlResult[]>("db_batch", { queries }),
};

const run = (sql: string) => executor.execute({ sql, params: [], method: "run" });

/** Нативна SQLite з'єднання не втрачає: незавершена транзакція могла лишитись після reload WebView. */
const STALE_TX = /within a transaction/i;

/**
 * Атомарний блок: BEGIN IMMEDIATE … COMMIT через `db_execute`; пакети всередині — SAVEPOINT-и.
 * Викликається лише на старті (до показу екранів), тож інші запити між командами не вклинюються.
 */
async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  try {
    await run("BEGIN IMMEDIATE");
  } catch (e) {
    if (!STALE_TX.test(String(e))) throw e;
    console.warn("finance: rolling back a transaction left by a previous page", e);
    await run("ROLLBACK");
    await run("BEGIN IMMEDIATE");
  }
  try {
    const out = await fn();
    await run("COMMIT");
    return out;
  } catch (e) {
    await run("ROLLBACK").catch((re: unknown) => console.error("finance: ROLLBACK failed", re));
    throw e;
  }
}

async function openTauriSql(): Promise<OpenedSql> {
  return {
    executor,
    // Кожен запит одразу в файлі (WAL) — відкладеного збереження немає.
    flush: async () => {},
    transaction,
    // Одне вікно на пристрої — блокування вкладок не потрібне.
    readOnly: false,
  };
}

let notify: Promise<FinanceNotify | null> | null = null;

/** Ключ конектора в системному сховищі (src-tauri/src/secrets.rs). Значення не логуються. */
export const tauriSecrets: SecretsHost = {
  get: (key: SecretKey) => invoke<string | null>("secret_get", { key }),
  set: (key: SecretKey, value: string | null) => invoke<void>("secret_set", { key, value }),
};

/** Діалог і файл — у Rust (src-tauri/src/files.rs); фронтенд не має дозволів fs/dialog. */
export const tauriFiles: FilesHost = {
  save: (fileName, kind, contents) =>
    invoke<string | null>("export_save", { fileName, kind, contents }),
  open: () => invoke<string | null>("import_pick"),
};

/**
 * POST до GAS через plugin-http (Rust, без CORS): scope — лише script.google.com/macros/s/* і
 * редирект відповіді script.googleusercontent.com/macros/echo* (capabilities/default.json).
 */
const syncFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const { fetch } = await import("@tauri-apps/plugin-http");
  return fetch(input, { ...init, connectTimeout: 15_000 });
}) as typeof fetch;

export const tauriPlatform: FinancePlatform = {
  mock: false,
  deviceKind: /android/i.test(navigator.userAgent) ? "android" : "pc",
  openSql: openTauriSql,
  // Ринок: plugin-http вантажиться при першому запиті (scope — лише хости провайдерів).
  http: pluginHttp(async () => (await import("@tauri-apps/plugin-http")).fetch as PluginFetch),
  secrets: tauriSecrets,
  syncTransport: (url) => httpTransport(url, syncFetch),
  files: tauriFiles,
  // Android — плагін lifeos-notify; ПК — status() каже supported: false → null.
  notify: () => {
    notify ??= createTauriNotify({ invoke: (cmd, args) => invoke(cmd, args) });
    return notify;
  },
};
