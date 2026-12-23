import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";
import { httpTransport, type SyncSecrets } from "@study/sync";
import { invoke } from "@tauri-apps/api/core";
import { fetch as httpFetch } from "@tauri-apps/plugin-http";
import { browserRestAlarm } from "./browser";
import type { FilesHost, OpenedSql, SportPlatform } from "./index";
import { createNotifyRestAlarm } from "./notify";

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
 * Викликається лише на старті (`sport.setup` до показу екранів), тож інші запити не вклинюються.
 */
async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  try {
    await run("BEGIN IMMEDIATE");
  } catch (e) {
    if (!STALE_TX.test(String(e))) throw e;
    console.warn("sport: rolling back a transaction left by a previous page", e);
    await run("ROLLBACK");
    await run("BEGIN IMMEDIATE");
  }
  try {
    const out = await fn();
    await run("COMMIT");
    return out;
  } catch (e) {
    await run("ROLLBACK").catch((re: unknown) => console.error("sport: ROLLBACK failed", re));
    throw e;
  }
}

export async function openTauriSql(): Promise<OpenedSql> {
  return {
    executor,
    // Кожен запит одразу в файлі (WAL) — відкладеного збереження немає.
    flush: async () => {},
    transaction,
    // Одне вікно на пристрої — блокування вкладок не потрібне.
    readOnly: false,
  };
}

/** Діалог і файл — у Rust (src-tauri/src/files.rs); фронтенд не має дозволів fs/dialog. */
export const tauriFiles: FilesHost = {
  save: (fileName, kind, contents) =>
    invoke<string | null>("export_save", { fileName, kind, contents }),
};

/** Ключ конектора в системному сховищі (src-tauri/src/secrets.rs). Значення не логуються. */
const secrets: SyncSecrets = {
  get: (key) => invoke<string | null>("secret_get", { key }),
  set: (key, value) => invoke<void>("secret_set", { key, value }),
};

/**
 * Tauri: SQLite у `<app data>/sport.sqlite`, без демо-даних. Android — шторка `lifeos-notify`
 * (відпочинок з точним будильником, «тренування триває»); ПК — сигнал у вікні, як у браузері.
 */
export async function createTauriPlatform(): Promise<SportPlatform> {
  const restAlarm = await createNotifyRestAlarm(
    { invoke: (cmd, args) => invoke(cmd, args) },
    browserRestAlarm(),
    {
      onOpen: () => {
        globalThis.location.hash = "#/session";
      },
    },
  );
  // Дії зі шторки застосовуються, коли застосунок повертається на екран.
  const drain = () => void restAlarm.drain();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") drain();
  });
  drain();
  return {
    mock: false,
    deviceKind: /android/i.test(navigator.userAgent) ? "android" : "pc",
    openSql: openTauriSql,
    restAlarm,
    files: tauriFiles,
    secrets,
    // Запит іде з Rust (без CORS); scope — лише хости Google Apps Script.
    syncTransport: (url) =>
      httpTransport(url, ((input: string, init?: RequestInit) =>
        httpFetch(input, { ...init, connectTimeout: 15_000 })) as typeof fetch),
  };
}
