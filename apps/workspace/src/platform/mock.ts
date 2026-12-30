import type { Connector, ConnectorHost } from "@study/agent-module";
import { createDemoConnector } from "@study/sync/demo";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { createFakeArchive } from "./archive";
import type { OpenedNotes, OpenedSql, WorkspacePlatform } from "./index";
import { createFakeFocus, type FakeFocusMode } from "./mockFocus";
import { createFakeUsage, type FakeUsageMode } from "./mockUsage";
import { asSnapshot, createPersistedVault, type VaultSnapshotStore } from "./notesPersist";
import { createFakeNotify, type DayNote, type TimerNote } from "./notify";
import { createPersistedSql, type DbSnapshotStore } from "./sqlPersist";

const IDB_NAME = "lifeos-workspace";
const IDB_STORE = "db";
const IDB_KEY = "workspace.sqlite";
/** Знімок сховища нотаток (той самий object store, окремий ключ). */
const IDB_VAULT_KEY = "notes.vault";
/** Корінь сховища в `MemoryFs`. */
const VAULT_ROOT = "/vault";
/** Web Lock: лише одна вкладка пише базу (інші — лише читання). */
const WRITER_LOCK = "lifeos-workspace-writer";

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("IndexedDB is not available in this browser"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function idbRequest<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  op: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const req = op(db.transaction(IDB_STORE, mode).objectStore(IDB_STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

/** Копія бази в IndexedDB. Помилка читання — виняток, а не «бази немає». */
function idbSnapshots(idb: IDBDatabase): DbSnapshotStore {
  return {
    async load() {
      const v = await idbRequest<unknown>(idb, "readonly", (s) => s.get(IDB_KEY));
      if (v === undefined) return null;
      if (v instanceof Uint8Array) return v;
      throw new Error("The saved workspace database is not readable");
    },
    async save(bytes) {
      await idbRequest(idb, "readwrite", (s) => s.put(bytes, IDB_KEY));
    },
  };
}

/** Знімок сховища нотаток в IndexedDB. Чуже значення — виняток, а не «сховища немає». */
function idbVault(idb: IDBDatabase): VaultSnapshotStore {
  return {
    async load() {
      const v = await idbRequest<unknown>(idb, "readonly", (s) => s.get(IDB_VAULT_KEY));
      return v === undefined ? null : asSnapshot(v);
    },
    async save(snapshot) {
      await idbRequest(idb, "readwrite", (s) => s.put(snapshot, IDB_VAULT_KEY));
    },
  };
}

/**
 * Перша вкладка тримає Web Lock до закриття й пише базу; наступні відкриваються лише для
 * читання (без збереження), поки перша не закриється. Без Web Locks — пишемо (одна вкладка).
 */
function requestWriter(): Promise<boolean> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    locks
      .request(WRITER_LOCK, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        // Тримаємо замок, доки живе сторінка.
        return lock ? new Promise<void>(() => {}) : undefined;
      })
      .catch((e: unknown) => {
        console.warn("workspace: Web Locks failed, opening as the writer", e);
        resolve(true);
      });
  });
}

let writerLock: Promise<boolean> | null = null;
/** Один замок на сторінку: база й сховище нотаток пишуться (чи ні) разом. */
const acquireWriter = () => {
  writerLock ??= requestWriter();
  return writerLock;
};

/** Збереження при `pagehide` / закритті / прихованні вкладки. */
function flushOnHide(flush: () => void) {
  addEventListener("pagehide", flush);
  addEventListener("beforeunload", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

/**
 * SQLite у браузері (sql.js, як `apps/app/src/platform/webSql.ts`) з копією в IndexedDB:
 * збереження через 150 мс після запису, примусово — при `pagehide` / прихованні вкладки.
 */
async function openMockSql(): Promise<OpenedSql> {
  const writer = await acquireWriter();
  const { default: initSqlJs } = await import("sql.js");
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const snapshots = idbSnapshots(await openIdb());
  const saved = await snapshots.load();
  const db = new SQL.Database(saved ?? undefined);
  const sql = createPersistedSql(db, snapshots, { readOnly: !writer });
  if (writer) flushOnHide(() => void sql.flush());
  return { ...sql, readOnly: !writer };
}

/**
 * Сховище нотаток у браузері: `MemoryFs` з копією в IndexedDB (ті самі правила, що й для бази:
 * збереження через 150 мс після зміни, примусово — при прихованні; друга вкладка — лише читання).
 * Порожнє сховище засівається демо-нотатками макета.
 */
async function openMockNotes(): Promise<OpenedNotes> {
  const writer = await acquireWriter();
  const { seedDemoVault } = await import("../shared/demoNotes");
  const vault = await createPersistedVault(idbVault(await openIdb()), VAULT_ROOT, {
    readOnly: !writer,
    seed: (fs) => seedDemoVault(fs, VAULT_ROOT),
  });
  if (writer) flushOnHide(() => void vault.flush());
  return {
    fs: vault.fs,
    root: VAULT_ROOT,
    readOnly: !writer,
    flush: vault.flush,
    modifiedAt: vault.modifiedAt,
  };
}

const fakeNotify = createFakeNotify();
// Лише демо в браузері: сценарії e2e дивляться, що йде в плагін, і «натискають» дії шторки.
if (new URLSearchParams(globalThis.location?.search ?? "").get("notify") === "debug") {
  Object.assign(globalThis, { __notify: fakeNotify });
}

// `?usage=denied|unsupported|error` — стани «Звіту дня»; типово — дозвіл є, сеанси вигадані.
const usageMode = new URLSearchParams(globalThis.location?.search ?? "").get("usage");
const fakeUsage = createFakeUsage((usageMode ?? "granted") as FakeUsageMode);
if (usageMode) Object.assign(globalThis, { __usage: fakeUsage });

// `?focus=on|off|stuck|unsupported|error` — стани вікна з планом (типово дозволів немає).
const focusMode = new URLSearchParams(globalThis.location?.search ?? "").get("focus");
const fakeFocus = createFakeFocus((focusMode ?? "off") as FakeFocusMode, () => ({
  day: (fakeNotify.calls.findLast((c) => c.method === "schedule")?.args[0] ??
    null) as DayNote | null,
  timer: (fakeNotify.calls.findLast((c) => c.method === "timer")?.args[0] ??
    null) as TimerNote | null,
}));
if (focusMode) Object.assign(globalThis, { __focus: fakeFocus });

// `?archive=none` — Archive на пристрої немає; типово — вигадані записи.
const archiveMode = new URLSearchParams(globalThis.location?.search ?? "").get("archive");

export const mockPlatform: WorkspacePlatform = {
  mock: true,
  deviceKind: "web",
  openSql: openMockSql,
  openNotes: openMockNotes,
  // Ключ Gemini — лише в пам'яті вкладки; тека нотаток — у IndexedDB; HTTP — fetch браузера.
  secrets: null,
  syncTransport: createDemoConnector(),
  notesFolder: null,
  fetch: null,
  browserNotifications: true,
  // Сповіщень пристрою немає: фейк записує виклики (видно налаштування «Сповіщення» в демо).
  notify: fakeNotify,
  desktopWidget: null,
  updater: null,
  connectors: createMockConnectors(),
  files: {
    search: async () => ({
      allowed: true,
      fragments: false,
      results: [
        {
          path: "/demo/Фото/Карпати/IMG_20251214_1130.jpg",
          name: "IMG_20251214_1130.jpg",
          kind: "photo",
          size: 3_100_000,
          modified: Date.UTC(2025, 11, 14, 11, 30),
        },
      ],
      indexed: 1,
      total: 1,
    }),
  },
  usage: fakeUsage,
  focus: fakeFocus,
  archive: createFakeArchive(archiveMode === "none"),
};

/** Браузер: конектори в пам'яті з двома демо-інструментами, нічого не запускається. */
function createMockConnectors(): ConnectorHost {
  let list: Connector[] = [];
  let next = 1;
  return {
    processes: true,
    list: async () => list,
    async save(draft, token) {
      const id = draft.id || `demo-${next++}`;
      const saved = { ...draft, id, hasToken: !!token };
      list = [...list.filter((c) => c.id !== id), saved];
      return saved;
    },
    async remove(id) {
      list = list.filter((c) => c.id !== id);
    },
    tools: async () => [
      { name: "search", description: "Search (demo)", inputSchema: {} },
      { name: "create", description: "Create (demo)", inputSchema: {} },
    ],
    call: async (_id, tool) => `demo: ${tool}`,
  };
}
