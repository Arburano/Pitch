/**
 * Великі файли цього пристрою (кадри для карток, аудіо пісень, картинки книг) — IndexedDB.
 * Не синхронізуються; рядки в базі тримають лише ключ, і без файла все працює далі.
 */
const DB = "study-files";
const STORE = "files";

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
  });
  return opening;
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    // Запис рахується, лише коли завершилась транзакція (диск може бути повний).
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error ?? req.error);
    tx.onerror = () => reject(tx.error ?? req.error);
  });
}

export const files = {
  put: async (key: string, blob: Blob): Promise<void> => {
    await run("readwrite", (s) => s.put(blob, key));
  },
  get: async (key: string): Promise<Blob | null> => {
    const value: unknown = await run("readonly", (s) => s.get(key));
    return value instanceof Blob ? value : null;
  },
  remove: async (key: string): Promise<void> => {
    await run("readwrite", (s) => s.delete(key));
  },
  /** Прибрати всі файли з префіксом (наприклад, картинки книги). */
  removeAll: async (prefix: string): Promise<void> => {
    await run("readwrite", (s) => s.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`)));
  },
};
