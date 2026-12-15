import { getMeta, type LocalStore, META, pendingCount, setMeta } from "@study/db";
import { FINANCE_SYNC_TABLES } from "@study/finance-module";
import { SyncError, type SyncReport, type SyncTransport, syncOnce } from "@study/sync";
import type { SecretsHost } from "../platform";

/** Адреса конектора — у `local_meta` цього пристрою (не секрет, не синхронізується). */
export const SYNC_URL_META = "finance_sync_url";
/** Ключ конектора — лише в системному сховищі (`platform.secrets`). */
export const SYNC_KEY_SECRET = "gas.key" as const;
/** Автоматична синхронізація, поки застосунок відкритий (і одразу після старту). */
export const SYNC_INTERVAL_MS = 60 * 60 * 1000;

export type SyncErrorKind =
  | "unauthorized"
  | "bad_request"
  | "busy"
  | "version"
  | "server"
  | "network"
  | "protocol"
  | "unknown";

export interface SyncState {
  loaded: boolean;
  url: string;
  hasKey: boolean;
  /** Системне сховище недоступне — ключ лише в пам'яті до закриття застосунку. */
  keyInMemory: boolean;
  syncing: boolean;
  /** Мс UTC останньої успішної синхронізації. */
  lastSyncAt: number | null;
  error: SyncErrorKind | null;
  /** Локальних змін у черзі. */
  pending: number;
}

export interface SyncDeps {
  store: LocalStore;
  secrets: SecretsHost;
  transport(url: string): SyncTransport;
  /** Не синхронізувати (база відкрита лише для читання в іншій вкладці). */
  readOnly?: boolean;
}

/** Веб-застосунок Apps Script: https://script.google.com/macros/s/<id>/exec */
export function isValidSyncUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return (
      u.protocol === "https:" &&
      u.hostname === "script.google.com" &&
      u.pathname.startsWith("/macros/s/") &&
      u.pathname.endsWith("/exec")
    );
  } catch {
    return false;
  }
}

export const syncErrorKind = (e: unknown): SyncErrorKind =>
  e instanceof SyncError ? e.code : "unknown";

export interface SyncController {
  getState(): SyncState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Зберегти адресу і (якщо не null) ключ; "" — прибрати ключ. */
  configure(url: string, apiKey: string | null): Promise<void>;
  disconnect(): Promise<void>;
  /** Один сеанс; null — не налаштовано, уже йде або лише перегляд. Помилка — у стані, не виняток. */
  syncNow(): Promise<SyncReport | null>;
  /** Після сеансу, що застосував чужі зміни (екрани треба перечитати). */
  onPulled(listener: (report: SyncReport) => void): () => void;
  refreshPending(): Promise<void>;
}

/**
 * Синхронізація Finance через GAS: лише таблиці `fin_*` (фільтр `syncOnce`, рішення 7),
 * адреса — у `local_meta`, ключ — у системному сховищі; помилки сховища → ключ у пам'яті.
 */
export function createSyncController(deps: SyncDeps): SyncController {
  let state: SyncState = {
    loaded: false,
    url: "",
    hasKey: false,
    keyInMemory: false,
    syncing: false,
    lastSyncAt: null,
    error: null,
    pending: 0,
  };
  let memoryKey: string | null = null;
  const listeners = new Set<() => void>();
  const pulledListeners = new Set<(r: SyncReport) => void>();
  const set = (patch: Partial<SyncState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };

  async function readKey(): Promise<string | null> {
    if (memoryKey) return memoryKey;
    try {
      return await deps.secrets.get(SYNC_KEY_SECRET);
    } catch (e) {
      // Текст помилки сховища не містить значення (secrets.rs) — можна логувати.
      console.warn("finance: the system keychain is unavailable", e);
      return null;
    }
  }

  const controller: SyncController = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onPulled(listener) {
      pulledListeners.add(listener);
      return () => pulledListeners.delete(listener);
    },

    async load() {
      const { db } = deps.store;
      const [url, key, last, pending] = await Promise.all([
        getMeta(db, SYNC_URL_META),
        readKey(),
        getMeta(db, META.lastSyncAt),
        pendingCount(deps.store),
      ]);
      set({
        loaded: true,
        url: url ?? "",
        hasKey: Boolean(key),
        lastSyncAt: last ? Number(last) : null,
        pending,
      });
    },

    async configure(url, apiKey) {
      const clean = url.trim();
      if (!isValidSyncUrl(clean)) throw new Error("invalid sync url");
      await setMeta(deps.store.db, SYNC_URL_META, clean);
      let keyInMemory = state.keyInMemory;
      let hasKey = state.hasKey;
      if (apiKey !== null) {
        const value = apiKey.trim() || null;
        try {
          await deps.secrets.set(SYNC_KEY_SECRET, value);
          memoryKey = null;
          keyInMemory = false;
        } catch (e) {
          console.warn("finance: keeping the sync key in memory only", e);
          memoryKey = value;
          keyInMemory = value !== null;
        }
        hasKey = value !== null;
      }
      set({ url: clean, hasKey, keyInMemory, error: null });
    },

    async disconnect() {
      await setMeta(deps.store.db, SYNC_URL_META, "");
      memoryKey = null;
      await deps.secrets
        .set(SYNC_KEY_SECRET, null)
        .catch((e: unknown) => console.warn("finance: could not remove the sync key", e));
      set({ url: "", hasKey: false, keyInMemory: false, error: null });
    },

    async syncNow() {
      if (state.syncing || deps.readOnly || !state.url) return null;
      const apiKey = await readKey();
      if (!apiKey) return null;
      set({ syncing: true, error: null });
      try {
        const report = await syncOnce(deps.store, deps.transport(state.url), {
          apiKey,
          tables: FINANCE_SYNC_TABLES,
        });
        set({ lastSyncAt: report.at, pending: await pendingCount(deps.store) });
        if (report.pulled > 0) for (const l of pulledListeners) l(report);
        return report;
      } catch (e) {
        const kind = syncErrorKind(e);
        // Лише код і повідомлення транспорту: ключ у них не потрапляє (він у тілі запиту).
        console.warn(`finance: sync failed (${kind})`);
        set({ error: kind });
        return null;
      } finally {
        set({ syncing: false });
      }
    },

    async refreshPending() {
      set({ pending: await pendingCount(deps.store) });
    },
  };
  return controller;
}
