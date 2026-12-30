import { type Kind, kindOf } from "./kinds";
import type { FileRef, IndexRecord } from "./record";

/** Що рушій дістає з файлу: вектори (і відбитки). Реалізація — у платформі додатка. */
export type Content = Pick<
  IndexRecord,
  "vectors" | "snippets" | "thumb" | "sha256" | "phash" | "width" | "height" | "taken" | "error"
>;

/** Рахувати зараз нема чим (модель не завантажилась): черга зупиняється, файл не стає «зламаним». */
export class Unavailable extends Error {}

export interface Embedder {
  /** Напр. `embeddinggemma-2/256/q4`: інша назва — вектори несумісні й рахуються заново. */
  model: string;
  read(file: FileRef, kind: Kind): Promise<Content>;
}

export interface IndexStore {
  list(): Promise<IndexRecord[]>;
  put(record: IndexRecord): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Спершу дешеве (текст), потім фото, звук і відео: пошук стає корисним якнайшвидше. */
const ORDER: Record<Kind, number> = { document: 0, photo: 1, audio: 2, video: 3, file: 4 };

export function planIndex(
  files: readonly FileRef[],
  records: readonly IndexRecord[],
  model: string,
): { read: FileRef[]; remove: string[] } {
  const known = new Map(records.map((r) => [r.path, r]));
  const present = new Set(files.map((f) => f.path));
  const read = files.filter((f) => {
    const r = known.get(f.path);
    return !r || r.size !== f.size || r.modified !== f.modified || r.model !== model;
  });
  read.sort((a, b) => ORDER[kindOf(a.path)] - ORDER[kindOf(b.path)] || b.modified - a.modified);
  return { read, remove: records.filter((r) => !present.has(r.path)).map((r) => r.path) };
}

export interface IndexProgress {
  done: number;
  total: number;
  failed: number;
}

/**
 * Проходить чергу по одному файлу й зберігає кожен одразу, тому зупинка (закрили ноут) нічого не
 * губить. Помилка одного файлу запам'ятовується і не зупиняє решту. `limit` — для телефона, де під
 * час пошуку довекторизовують лише трохи свіжого.
 */
export async function runIndex(
  files: readonly FileRef[],
  store: IndexStore,
  embedder: Embedder,
  options: { signal?: AbortSignal; limit?: number; onProgress?: (p: IndexProgress) => void } = {},
): Promise<IndexProgress> {
  const plan = planIndex(files, await store.list(), embedder.model);
  for (const path of plan.remove) await store.remove(path);
  const queue = plan.read.slice(0, options.limit ?? plan.read.length);
  const progress = { done: 0, total: queue.length, failed: 0 };
  for (const file of queue) {
    if (options.signal?.aborted) break;
    const kind = kindOf(file.path);
    const base = { ...file, kind, model: embedder.model };
    try {
      await store.put({ ...base, ...(await embedder.read(file, kind)) });
    } catch (error) {
      if (error instanceof Unavailable) throw error;
      if (options.signal?.aborted) break;
      progress.failed++;
      await store.put({
        ...base,
        vectors: [],
        error: error instanceof Error ? error.message : String(error),
      });
    }
    progress.done++;
    options.onProgress?.({ ...progress });
  }
  return progress;
}
