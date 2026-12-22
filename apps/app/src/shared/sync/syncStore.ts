import { getMeta, META, pendingCount } from "@study/db";
import { httpTransport, SyncError, syncOnce } from "@study/sync";
import { create } from "zustand";
import { platform } from "../../platform";
import { getLocalStore } from "../data/localStore";

const URL_KEY = "sync.url";
/** Ключ конектора — у системному сховищі секретів, не в налаштуваннях і не в БД. */
const API_KEY_SECRET = "gas_api_key";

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
  syncing: boolean;
  lastSyncAt: number | null;
  pending: number;
  error: SyncErrorKind | null;
  load(): Promise<void>;
  configure(url: string, apiKey: string | null): Promise<void>;
  disconnect(): Promise<void>;
  syncNow(): Promise<void>;
  refreshPending(): Promise<void>;
}

/** Веб-застосунок Apps Script: https://script.google.com/macros/s/<id>/exec */
export function isValidSyncUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" && u.hostname === "script.google.com" && u.pathname.endsWith("/exec")
    );
  } catch {
    return false;
  }
}

export const useSync = create<SyncState>()((set, get) => ({
  loaded: false,
  url: "",
  hasKey: false,
  syncing: false,
  lastSyncAt: null,
  pending: 0,
  error: null,

  async load() {
    const [url, key, store] = await Promise.all([
      platform.kv.get(URL_KEY),
      platform.secrets.get(API_KEY_SECRET),
      getLocalStore(),
    ]);
    const last = await getMeta(store.db, META.lastSyncAt);
    set({
      loaded: true,
      url: url ?? "",
      hasKey: Boolean(key),
      lastSyncAt: last ? Number(last) : null,
      pending: await pendingCount(store),
    });
  },

  async configure(url, apiKey) {
    await platform.kv.set(URL_KEY, url.trim());
    if (apiKey !== null) await platform.secrets.set(API_KEY_SECRET, apiKey.trim() || null);
    set({
      url: url.trim(),
      hasKey: apiKey === null ? get().hasKey : Boolean(apiKey.trim()),
      error: null,
    });
  },

  async disconnect() {
    await platform.kv.remove(URL_KEY);
    await platform.secrets.set(API_KEY_SECRET, null);
    set({ url: "", hasKey: false, error: null });
  },

  async syncNow() {
    const { url, syncing } = get();
    if (syncing || !url) return;
    const apiKey = await platform.secrets.get(API_KEY_SECRET);
    if (!apiKey) return;
    set({ syncing: true, error: null });
    try {
      const store = await getLocalStore();
      const report = await syncOnce(store, httpTransport(url), { apiKey });
      set({ lastSyncAt: report.at, pending: await pendingCount(store) });
    } catch (e) {
      set({ error: e instanceof SyncError ? e.code : "unknown" });
    } finally {
      set({ syncing: false });
    }
  },

  async refreshPending() {
    set({ pending: await pendingCount(await getLocalStore()) });
  },
}));
