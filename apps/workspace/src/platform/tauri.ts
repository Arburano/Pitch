import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";
import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  NotesFolderHost,
  OpenedNotes,
  OpenedSql,
  SecretKey,
  SecretsHost,
  WorkspacePlatform,
} from "./index";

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
 * У Tauri демо-сіду немає, тож `transaction()` зараз не викликається; якщо знадобиться під час
 * роботи — потрібна окрема Rust-команда або черга (див. tasks/finance-android/notes.md).
 */
async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  try {
    await run("BEGIN IMMEDIATE");
  } catch (e) {
    if (!STALE_TX.test(String(e))) throw e;
    console.warn("workspace: rolling back a transaction left by a previous page", e);
    await run("ROLLBACK");
    await run("BEGIN IMMEDIATE");
  }
  try {
    const out = await fn();
    await run("COMMIT");
    return out;
  } catch (e) {
    await run("ROLLBACK").catch((re: unknown) => console.error("workspace: ROLLBACK failed", re));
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

/** Ключ Gemini у системному сховищі (src-tauri/src/secrets.rs). Значення не логуються. */
export const tauriSecrets: SecretsHost = {
  get: (key: SecretKey) => invoke<string | null>("secret_get", { key }),
  set: (key: SecretKey, value: string | null) => invoke<void>("secret_set", { key, value }),
};

/** Обрана тека нотаток (не секрет): шлях лише на цьому пристрої. */
export const NOTES_PATH_KEY = "workspace.notesPath";

/** Шляхи для `@study/notes-module` — з `/`, як у Archive (Windows приймає обидва). */
const slashes = (p: string) => p.replace(/\\/g, "/");

export interface FolderDeps {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  pick: (() => Promise<string | null>) | null;
}

/**
 * Тека нотаток: збережений вибір дозволяється в fs-scope заново при кожному запуску
 * (`notes_allow_dir`); не вдалося (теку видалили, диск від'єднано) — типова тека, а вибір
 * лишається збереженим, поки користувач не змінить його в налаштуваннях.
 */
export function createNotesFolder(deps: FolderDeps): NotesFolderHost {
  let current: Promise<{ path: string; isDefault: boolean }> | null = null;
  const fallback = async () => ({
    path: slashes(await deps.invoke<string>("notes_default_dir")),
    isDefault: true,
  });
  const resolve = async () => {
    const saved = deps.storage?.getItem(NOTES_PATH_KEY) ?? null;
    if (saved) {
      try {
        return {
          path: slashes(await deps.invoke<string>("notes_allow_dir", { path: saved })),
          isDefault: false,
        };
      } catch (e) {
        console.warn("workspace: the chosen notes folder is not available, using the default", e);
      }
    }
    return fallback();
  };
  let isDefault = true;
  const adopt = (p: Promise<{ path: string; isDefault: boolean }>) => {
    current = p.then(
      (r) => {
        isDefault = r.isDefault;
        return r;
      },
      (e: unknown) => {
        current = null;
        throw e;
      },
    );
    return current;
  };
  const load = () => current ?? adopt(resolve());
  return {
    path: async () => (await load()).path,
    isDefault: () => isDefault,
    async set(path) {
      if (path === null) {
        deps.storage?.removeItem(NOTES_PATH_KEY);
        return (await adopt(fallback())).path;
      }
      const real = await deps.invoke<string>("notes_allow_dir", { path });
      deps.storage?.setItem(NOTES_PATH_KEY, real);
      return (await adopt(Promise.resolve({ path: slashes(real), isDefault: false }))).path;
    },
    pick: deps.pick,
  };
}

const isAndroid = () => /android/i.test(globalThis.navigator?.userAgent ?? "");

export async function tauriPlatform(): Promise<WorkspacePlatform> {
  const [{ tauriNotesFs }, http, dialog, { createTauriNotify }] = await Promise.all([
    import("./tauriFs"),
    import("@tauri-apps/plugin-http"),
    import("@tauri-apps/plugin-dialog"),
    import("./notify"),
  ]);
  // Android — шторка; ПК — status() каже supported: false → null.
  const notify = await createTauriNotify({
    invoke: (cmd, args) => invoke(cmd, args),
    newChannel: () => new Channel<unknown>(),
  });
  const notesFolder = createNotesFolder({
    invoke: (cmd, args) => invoke(cmd, args),
    storage: globalThis.localStorage ?? null,
    // Android: системний вибір теки дає content://, які tauri-plugin-fs не пише як звичайну теку.
    pick: isAndroid()
      ? null
      : async () => {
          const r = await dialog.open({ directory: true, multiple: false });
          return typeof r === "string" ? r : null;
        },
  });
  const openNotes = async (): Promise<OpenedNotes> => ({
    fs: tauriNotesFs,
    root: await notesFolder.path(),
    readOnly: false,
    // Кожна зміна одразу на диску.
    flush: async () => {},
  });
  return {
    mock: false,
    deviceKind: isAndroid() ? "android" : "pc",
    openSql: openTauriSql,
    openNotes,
    secrets: tauriSecrets,
    notesFolder,
    // CORS і CSP оминаються: запит іде з Rust; scope — лише generativelanguage.googleapis.com.
    fetch: (input, init) => http.fetch(input, init),
    browserNotifications: false,
    notify,
  };
}
