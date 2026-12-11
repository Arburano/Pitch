import { NetworkError, ProviderError, type WebResult, type WebSearch } from "@study/providers";
import type { ItemEntry } from "@study/vault";

export interface SearchQuery {
  query: string;
  language: string;
}

/** Мінімальний вигляд запису архіву для промптів: підходить і `ItemEntry`, і звичайний об'єкт. */
export interface ArchiveEntry {
  title?: string | null;
  aiSummary?: string | null;
  preview?: string | null;
}

export type ArchiveInput = ArchiveEntry | ItemEntry;

/** Зводить `ItemEntry` до `ArchiveEntry`. */
export function archiveEntryOf(e: ArchiveInput): ArchiveEntry {
  if ("item" in e) {
    return { title: e.title ?? null, aiSummary: e.item.aiSummary ?? null, preview: e.preview };
  }
  return e;
}

export const clipText = (s: string, max: number): string =>
  s.length <= max ? s : `${s.slice(0, max)}…`;

/**
 * Запити × провайдери паралельно; результати чергуються за позицією (round-robin),
 * без дублів за URL і без порожніх заголовків. Помилка одного провайдера пропускається;
 * якщо впали всі виклики і всі — мережеві, кидається `NetworkError`.
 */
export async function gatherEvidence(
  searches: WebSearch[],
  queries: SearchQuery[],
  opts: { perQuery?: number; max?: number } = {},
): Promise<WebResult[]> {
  const perQuery = opts.perQuery ?? 3;
  const max = opts.max ?? 18;
  const calls = queries.flatMap((q) => searches.map((s) => ({ q, s })));
  const settled = await Promise.all(
    calls.map(async ({ q, s }): Promise<WebResult[] | ProviderError> => {
      try {
        return await s.search(q.query, { limit: perQuery, language: q.language });
      } catch (e) {
        if (e instanceof ProviderError) return e;
        throw e;
      }
    }),
  );
  const errors = settled.filter((r): r is ProviderError => r instanceof ProviderError);
  if (
    errors.length > 0 &&
    errors.length === settled.length &&
    errors.every((e) => e instanceof NetworkError)
  ) {
    throw new NetworkError("No connection to search sources");
  }
  const lists = settled
    .filter((r): r is WebResult[] => Array.isArray(r))
    .map((l) => l.slice(0, perQuery));
  const out: WebResult[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest && out.length < max; i++) {
    for (const list of lists) {
      const r = list[i];
      if (!r || out.length >= max) continue;
      if (r.title.trim() === "" || seen.has(r.url)) continue;
      seen.add(r.url);
      out.push(r);
    }
  }
  return out;
}

/** Блок `[n] Title (source, url)\nsnippet\n\n` для промпту. */
export function sourcesBlock(sources: WebResult[]): string {
  return sources
    .map((s, i) => {
      const snippet = s.snippet.trim() === "" ? "" : `${s.snippet}\n`;
      return `[${i + 1}] ${s.title} (${s.source}, ${s.url})\n${snippet}\n`;
    })
    .join("");
}

/** Лише числа в діапазоні 1..length (дробові усікаються, як `toInt()` у Dart). */
export function refsIn(v: unknown, length: number): number[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((n): n is number => typeof n === "number" && n >= 1 && n <= length)
    .map((n) => Math.trunc(n));
}

/** Запити моделі: мова в нижньому регістрі (дефолт `en`), порожні відкидаються. */
export function queriesIn(v: unknown, max = 3): SearchQuery[] {
  if (!Array.isArray(v)) return [];
  const out: SearchQuery[] = [];
  for (const q of v) {
    if (typeof q !== "object" || q === null || Array.isArray(q)) continue;
    const o = q as Record<string, unknown>;
    const query = typeof o.query === "string" ? o.query.trim() : "";
    if (query === "") continue;
    const lang = typeof o.language === "string" ? o.language.trim().toLowerCase() : "";
    out.push({ query, language: lang === "" ? "en" : lang });
    if (out.length >= max) break;
  }
  return out;
}

export const stringsIn = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim())
    : [];
