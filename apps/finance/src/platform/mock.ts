import { createDemoConnector } from "@study/sync/demo";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { browserFiles } from "./files";
import type { FinancePlatform, OpenedSql } from "./index";
import { memorySecrets } from "./memorySecrets";
import { mockMarketHttp } from "./mockMarket";
import { createFakeNotify } from "./notify";
import { createPersistedSql, type DbSnapshotStore } from "./sqlPersist";

const IDB_NAME = "lifeos-finance";
const IDB_STORE = "db";
const IDB_KEY = "finance.sqlite";
/** Web Lock: лише одна вкладка пише базу (інші — лише читання). */
const WRITER_LOCK = "lifeos-finance-writer";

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
      throw new Error("The saved finance database is not readable");
    },
    async save(bytes) {
      await idbRequest(idb, "readwrite", (s) => s.put(bytes, IDB_KEY));
    },
  };
}

/**
 * Перша вкладка тримає Web Lock до закриття й пише базу; наступні відкриваються лише для
 * читання (без збереження), поки перша не закриється. Без Web Locks — пишемо (одна вкладка).
 */
function acquireWriter(): Promise<boolean> {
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
        console.warn("finance: Web Locks failed, opening as the writer", e);
        resolve(true);
      });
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
  if (writer) {
    const flush = () => void sql.flush();
    addEventListener("pagehide", flush);
    addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }
  return { ...sql, readOnly: !writer };
}

const fakeNotify = createFakeNotify();

export const mockPlatform: FinancePlatform = {
  mock: true,
  deviceKind: "web",
  openSql: openMockSql,
  // Демо записує виклики (видно в DevTools: __financeNotify.calls) і нічого не показує.
  notify: async () => {
    (globalThis as { __financeNotify?: unknown }).__financeNotify = fakeNotify;
    return fakeNotify;
  },
  // Ринок демо — фікстури у форматі провайдерів (mockMarket.ts), мережі немає. Курси НБУ демо
  // ті самі, що були фіксованими в F7 (USD 41,50, EUR 45,20).
  http: mockMarketHttp(),
  secrets: memorySecrets(),
  // Синхронізація демо — конектор у пам'яті (demoSync.ts): мережі й справжнього аркуша немає.
  syncTransport: createDemoConnector(),
  files: browserFiles,
};
