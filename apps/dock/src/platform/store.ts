import type { IndexRecord } from "@study/search";
import type { DockStore, Saved } from "./types";

/**
 * Індекс у IndexedDB WebView: пише по одному запису, вектори й мініатюри зберігає як є. Це лише
 * кеш — усе перераховується з файлів.
 */
export function indexedDbStore(name = "ai-dock"): DockStore {
  const done = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("files", { keyPath: "path" });
        request.result.createObjectStore("decisions");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return opened;
  };
  const table = async (store: string, mode: IDBTransactionMode) =>
    (await open()).transaction(store, mode).objectStore(store);

  return {
    list: async () => done<IndexRecord[]>((await table("files", "readonly")).getAll()),
    put: async (record) => void (await done((await table("files", "readwrite")).put(record))),
    remove: async (path) => void (await done((await table("files", "readwrite")).delete(path))),
    async decisions() {
      const store = await table("decisions", "readonly");
      const [keys, values] = await Promise.all([
        done(store.getAllKeys()),
        done<Saved[]>(store.getAll()),
      ]);
      return new Map(keys.map((k, i) => [String(k), values[i] as Saved]));
    },
    async decide(path, saved) {
      const store = await table("decisions", "readwrite");
      if (saved) await done(store.put(saved, path));
      else await done(store.delete(path));
    },
  };
}
