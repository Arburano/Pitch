import {
  type DictionaryHit,
  type DictionaryInfo,
  dictionaryInfo,
  importDictionary,
  lookupWord,
  removeDictionary,
} from "@study/db";
import { create } from "zustand";
import { platform } from "../../platform";
import { getLocalStore } from "../data/localStore";

/**
 * Офлайн-словник EN → UK (docs/ARCHITECTURE.md, «Словник»): пакет із релізу `dict-en`
 * завантажується на вимогу й імпортується в локальну SQLite. Спільний для плеєра й налаштувань.
 */
export const DICTIONARY_URL =
  import.meta.env.VITE_DICTIONARY_URL ??
  "https://github.com/Arburano/Pitch/releases/download/dict-en/en-uk.jsonl.gz";

/** Приблизний розмір пакета для підказки до завантаження, МБ. */
export const DICTIONARY_SIZE_MB = 11;

export type { DictionaryHit, DictionaryInfo };

/** Завантаження й імпорт ідуть потоком одночасно. */
export interface InstallProgress {
  /** Частка завантаженого 0..1; null — сервер не дав розміру. */
  fraction: number | null;
  /** Скільки статей уже імпортовано. */
  entries: number;
}

interface DictionaryState {
  /** undefined — ще не перевірено, null — не встановлено. */
  info: DictionaryInfo | null | undefined;
  progress: InstallProgress | null;
  error: string | null;
  refresh: () => Promise<void>;
  install: () => Promise<void>;
  remove: () => Promise<void>;
}

/** Рядки тексту з потоку байтів .gz. */
async function* gzipLines(
  body: ReadableStream<Uint8Array>,
  onBytes: (n: number) => void,
): AsyncGenerator<string> {
  const counted = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        onBytes(chunk.byteLength);
        controller.enqueue(new Uint8Array(chunk));
      },
    }),
  );
  const reader = counted.pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    yield* lines;
  }
  rest += decoder.decode();
  if (rest) yield rest;
}

export const useDictionary = create<DictionaryState>((set, get) => ({
  info: undefined,
  progress: null,
  error: null,
  refresh: async () => {
    const store = await getLocalStore();
    set({ info: await dictionaryInfo(store) });
  },
  install: async () => {
    if (get().progress) return;
    set({ progress: { fraction: null, entries: 0 }, error: null });
    try {
      const res = await platform.fetch(DICTIONARY_URL);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get("content-length")) || 0;
      let received = 0;
      let entries = 0;
      const report = () =>
        set({ progress: { fraction: total ? Math.min(1, received / total) : null, entries } });
      const lines = gzipLines(res.body, (n) => {
        received += n;
      });
      const store = await getLocalStore();
      const info = await importDictionary(store, lines, (n) => {
        entries = n;
        report();
      });
      set({ info, progress: null });
    } catch (e) {
      set({ progress: null, error: e instanceof Error ? e.message : String(e) });
      await get().refresh();
    }
  },
  remove: async () => {
    await removeDictionary(await getLocalStore());
    set({ info: null });
  },
}));

/** Статті для слова (порожньо — не знайдено або словник не встановлено). */
export async function lookup(word: string, next: readonly string[]): Promise<DictionaryHit[]> {
  return lookupWord(await getLocalStore(), word, next);
}
