import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import type { OpenedSql, RestAlarmHost, SportPlatform } from "./index";
import { createPersistedSql, type DbSnapshotStore } from "./sqlPersist";

const IDB_NAME = "lifeos-sport";
const IDB_STORE = "db";
const IDB_KEY = "sport.sqlite";
/** Web Lock: лише одна вкладка пише базу (інші — лише читання). */
const WRITER_LOCK = "lifeos-sport-writer";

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
      throw new Error("The saved sport database is not readable");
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
        console.warn("sport: Web Locks failed, opening as the writer", e);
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

/** Сигнал у вкладці: таймер до `atMs`, вібрація й короткий тон Web Audio (без файлів). */
function browserRestAlarm(): RestAlarmHost {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const beep = () => {
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
      osc.onended = () => void ctx.close();
    } catch (e) {
      console.warn("sport: rest tone failed", e);
    }
  };
  return {
    schedule(atMs, opts) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          if (opts.vibrate) globalThis.navigator?.vibrate?.([200, 100, 200]);
          if (opts.sound) beep();
        },
        Math.max(0, atMs - Date.now()),
      );
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export const mockPlatform: SportPlatform = {
  mock: true,
  deviceKind: "web",
  openSql: openMockSql,
  restAlarm: browserRestAlarm(),
};
