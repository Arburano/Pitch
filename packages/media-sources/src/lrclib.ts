import { z } from "zod";
import { type Fetch, getJson } from "./http";

const Item = z.object({
  id: z.number(),
  trackName: z.string(),
  artistName: z.string().nullish(),
  albumName: z.string().nullish(),
  duration: z.number().nullish(),
  instrumental: z.boolean().nullish(),
  plainLyrics: z.string().nullish(),
  syncedLyrics: z.string().nullish(),
});

export interface LyricsHit {
  id: number;
  title: string;
  artist: string;
  album: string;
  durationSec: number | null;
  /** LRC або звичайний текст. */
  text: string;
  timed: boolean;
}

/**
 * LRCLIB (lrclib.net): безкоштовно, без ключа. Тексти захищені авторським правом, тому
 * зберігаються лише на пристрої. Спершу — з часом і тієї ж тривалості, що й файл.
 */
export async function findLyrics(
  fetch: Fetch,
  q: { title: string; artist?: string; durationSec?: number | null },
): Promise<LyricsHit[]> {
  const params = new URLSearchParams({ track_name: q.title });
  if (q.artist) params.set("artist_name", q.artist);
  const data = await getJson(fetch, "LRCLIB", `https://lrclib.net/api/search?${params}`);
  const hits: LyricsHit[] = [];
  for (const raw of Array.isArray(data) ? data : []) {
    const r = Item.safeParse(raw);
    if (!r.success || r.data.instrumental) continue;
    const text = r.data.syncedLyrics || r.data.plainLyrics;
    if (!text) continue;
    hits.push({
      id: r.data.id,
      title: r.data.trackName,
      artist: r.data.artistName ?? "",
      album: r.data.albumName ?? "",
      durationSec: r.data.duration ?? null,
      text,
      timed: Boolean(r.data.syncedLyrics),
    });
  }
  const off = (h: LyricsHit) =>
    q.durationSec && h.durationSec ? Math.abs(h.durationSec - q.durationSec) : 0;
  // Інша тривалість — інший запис: час рядків не збіжиться.
  const wrong = (h: LyricsHit) => (off(h) > 3 ? 1 : 0);
  return hits.sort(
    (a, b) => wrong(a) - wrong(b) || Number(b.timed) - Number(a.timed) || off(a) - off(b),
  );
}
