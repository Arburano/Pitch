/** Відповідь плагіна `lifeos-archive`; `available: false` — Archive на пристрої немає. */
export interface ArchiveRecent {
  available: boolean;
  /** Коли зберігали записи (мс UTC), від найновішого. */
  times: number[];
  /** Останній запис: `item.json` як є й початок `raw.txt`. */
  last?: { json: string; text: string } | null;
}

/** Нове в Archive (лише читання). */
export interface ArchiveHost {
  recent(sinceMs: number): Promise<ArchiveRecent>;
}

export const createTauriArchive = (
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
): ArchiveHost => ({
  recent: (sinceMs) => invoke<ArchiveRecent>("plugin:lifeos-archive|recent", { sinceMs }),
});

const HOUR = 3_600_000;

/** Браузерне демо: два записи за останні хвилини й три за попередні дні. */
export const createFakeArchive = (none: boolean): ArchiveHost => ({
  recent: async (sinceMs) => {
    if (none) return { available: false, times: [] };
    const now = Date.now();
    const times = [0.1, 0.3, 26, 50, 98].map((h) => now - h * HOUR);
    return {
      available: true,
      times: times.filter((t) => t >= sinceMs),
      last: {
        json: JSON.stringify({
          id: "demo",
          source: { title: "Growth-маркетинг: як утримати користувачів" },
        }),
        text: "https://dou.ua/lenta/articles/growth-marketing/",
      },
    };
  },
});
