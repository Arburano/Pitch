import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";
import { httpTransport } from "@study/sync";
import type { VaultFs } from "@study/vault";
import { Channel, invoke } from "@tauri-apps/api/core";
import { createTauriArchive } from "./archive";
import { createTauriFocus } from "./focus";
import type {
  NotesFolderHost,
  OpenedNotes,
  OpenedSql,
  SecretKey,
  SecretsHost,
  SharedFolderHost,
  WorkspacePlatform,
} from "./index";
import { cleanupMigrated, type MigrationReport, migrateNotes } from "./notesMigrate";
import {
  createSafFs,
  filesStatus,
  type PluginInvoke,
  pickTree,
  releaseTree,
  SAF_NOTES_ROOT,
  type SafFs,
  type SharedTree,
} from "./safFs";
import { createTauriUsage } from "./usage";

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

/** Обрана спільна тека LifeOS (URI дозволу SAF, не секрет) — лише на цьому пристрої. */
export const SHARED_TREE_KEY = "workspace.lifeosTree";
/** Звіт перенесення нотаток, поки стару приватну копію не прибрано. */
export const MIGRATION_KEY = "workspace.notesMigration";

export interface SharedDeps {
  invoke: PluginInvoke;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** Приватна тека нотаток (`<app data>/Notes`) і її ФС — звідки переносимо. */
  privateRoot(): Promise<string>;
  privateFs: VaultFs;
  now(): Date;
  /** Суфікс конфліктної копії (`з телефона`). */
  conflictSuffix: string;
}

/**
 * Спільна тека LifeOS на Android (SAF). Дозвіл перевіряється в `status` при кожному запуску:
 * після перевстановлення URI в сховищі вже немає (localStorage теж видаляється), а якщо дозвіл
 * відкликали — `lost()`, і застосунок просить обрати теку знову (нотатки тим часом — у приватній).
 */
export function createSharedFolder(deps: SharedDeps): SharedFolderHost & {
  fsFor(tree: SharedTree): SafFs;
} {
  let checked: Promise<SharedTree | null> | null = null;
  let lost = false;
  const fsCache = new Map<string, SafFs>();
  const fsFor = (tree: SharedTree) => {
    let f = fsCache.get(tree.uri);
    if (!f) {
      f = createSafFs(deps.invoke, tree.uri);
      fsCache.set(tree.uri, f);
    }
    return f;
  };
  const check = async (): Promise<SharedTree | null> => {
    const saved = deps.storage?.getItem(SHARED_TREE_KEY) ?? null;
    if (!saved) return null;
    const { trees } = await filesStatus(deps.invoke);
    const tree = trees.find((t) => t.uri === saved) ?? null;
    lost = tree === null;
    return tree;
  };
  const readReport = (): MigrationReport | null => {
    const raw = deps.storage?.getItem(MIGRATION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MigrationReport;
    } catch {
      return null;
    }
  };
  const current = () => {
    checked ??= check().catch((e: unknown) => {
      checked = null;
      console.warn("workspace: could not check the LifeOS folder", e);
      return null;
    });
    return checked;
  };
  return {
    fsFor,
    current,
    lost: () => lost,
    async choose() {
      const tree = await pickTree(deps.invoke);
      if (!tree) return null;
      const previous = deps.storage?.getItem(SHARED_TREE_KEY) ?? null;
      const report = await migrateNotes(
        { fs: deps.privateFs, root: await deps.privateRoot() },
        { fs: fsFor(tree), root: SAF_NOTES_ROOT },
        { now: deps.now(), conflictSuffix: deps.conflictSuffix },
      );
      deps.storage?.setItem(SHARED_TREE_KEY, tree.uri);
      deps.storage?.setItem(MIGRATION_KEY, JSON.stringify(report));
      if (previous && previous !== tree.uri) {
        await releaseTree(deps.invoke, previous).catch((e: unknown) =>
          console.warn("workspace: could not release the previous LifeOS folder", e),
        );
      }
      lost = false;
      checked = Promise.resolve(tree);
      return { tree, report };
    },
    migration: readReport,
    async cleanup() {
      const report = readReport();
      const tree = await current();
      if (!report || !tree) return { removed: 0, kept: [] };
      const out = await cleanupMigrated(
        { fs: deps.privateFs, root: await deps.privateRoot() },
        { fs: fsFor(tree), root: SAF_NOTES_ROOT },
        report.conflicts,
      );
      if (out.kept.length === 0) deps.storage?.removeItem(MIGRATION_KEY);
      return out;
    },
  };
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
    display: async () => (await load()).path,
    shared: null,
  };
}

const isAndroid = () => /android/i.test(globalThis.navigator?.userAgent ?? "");

export async function tauriPlatform(): Promise<WorkspacePlatform> {
  const [{ tauriNotesFs, tauriModifiedAt }, http, dialog, { createTauriNotify }] =
    await Promise.all([
      import("./tauriFs"),
      import("@tauri-apps/plugin-http"),
      import("@tauri-apps/plugin-dialog"),
      import("./notify"),
    ]);
  const { createDesktopUpdater } = await import("./updater");
  const { createTauriConnectors } = await import("./connectors");
  // Android — шторка; ПК — status() каже supported: false → null.
  const notify = await createTauriNotify({
    invoke: (cmd, args) => invoke(cmd, args),
    newChannel: () => new Channel<unknown>(),
  });
  const base = createNotesFolder({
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
  // Android: спільна тека LifeOS (SAF); до вибору — приватна `<app data>/Notes` (типова тека).
  const shared = isAndroid()
    ? createSharedFolder({
        invoke: (cmd, args) => invoke(cmd, args),
        storage: globalThis.localStorage ?? null,
        privateRoot: () => base.path(),
        privateFs: tauriNotesFs,
        now: () => new Date(),
        conflictSuffix: /^uk\b/i.test(globalThis.navigator?.language ?? "uk")
          ? "з телефона"
          : "from phone",
      })
    : null;
  const notesFolder: NotesFolderHost = shared
    ? {
        path: async () => ((await shared.current()) ? SAF_NOTES_ROOT : base.path()),
        isDefault: () => base.isDefault(),
        set: (path) => base.set(path),
        pick: null,
        async display() {
          const tree = await shared.current();
          return tree ? `${tree.name}/Notes` : base.path();
        },
        shared,
      }
    : base;
  const openNotes = async (): Promise<OpenedNotes> => {
    const tree = shared ? await shared.current() : null;
    if (tree && shared) {
      const fs = shared.fsFor(tree);
      return {
        fs,
        root: SAF_NOTES_ROOT,
        readOnly: false,
        flush: async () => {},
        modifiedAt: (p) => fs.modifiedAt(p),
      };
    }
    return {
      fs: tauriNotesFs,
      root: await base.path(),
      readOnly: false,
      // Кожна зміна одразу на диску.
      flush: async () => {},
      modifiedAt: tauriModifiedAt,
    };
  };
  return {
    mock: false,
    deviceKind: isAndroid() ? "android" : "pc",
    openSql: openTauriSql,
    openNotes,
    secrets: tauriSecrets,
    notesFolder,
    // POST до GAS теж із Rust; scope — script.google.com/macros/s/* і редирект відповіді.
    syncTransport: (url) =>
      httpTransport(url, ((input: string, init?: RequestInit) =>
        http.fetch(input, { ...init, connectTimeout: 15_000 })) as typeof fetch),
    // CORS і CSP оминаються: запит іде з Rust; scope — лише generativelanguage.googleapis.com.
    fetch: (input, init) => http.fetch(input, init),
    browserNotifications: false,
    notify,
    desktopWidget: isAndroid()
      ? null
      : {
          open: () => invoke<void>("widget_open"),
          showMain: () => invoke<void>("widget_show_main"),
        },
    connectors: createTauriConnectors(!isAndroid()),
    updater:
      !isAndroid() && import.meta.env.VITE_UPDATES === "github" ? createDesktopUpdater() : null,
    usage: createTauriUsage((cmd, args) => invoke(cmd, args)),
    focus: createTauriFocus((cmd, args) => invoke(cmd, args)),
    archive: createTauriArchive((cmd, args) => invoke(cmd, args)),
    files: isAndroid() ? null : { search: (query) => invoke("dock_search", { query }) },
  };
}
