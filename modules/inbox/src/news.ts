import type { FeedEntry, FeedReader, Llm } from "@study/providers";
import { canonicalizeUrl, type Item, Source, type Vault } from "@study/vault";
import { type Digest, Digester, type DigestPeriod, withinPeriod } from "./research/digest";

/** Most entries kept in the local news cache. */
export const NEWS_MAX_ENTRIES = 500;
/** Entries older than this many days are dropped on merge. */
export const NEWS_KEEP_DAYS = 30;
/** The feed is refreshed on open when the last full refresh is older than this. */
export const NEWS_STALE_MS = 30 * 60_000;

const DAY_MS = 86_400_000;

/** Local cache of News (never inside `Inbox/`, never synced): entries, per-source errors, digests. */
export interface NewsCache {
  entries: FeedEntry[];
  /** UTC ISO of the last full refresh. */
  fetchedAt?: string;
  /** Last error message by source id. */
  errors: Record<string, string>;
  /** At most one digest per period. */
  digests: Digest[];
}

export const emptyNewsCache = (): NewsCache => ({ entries: [], errors: {}, digests: [] });

/** Where the cache lives: `localStorage` in the app, a file in the config dir for the CLI. */
export interface NewsCacheStore {
  load(): Promise<NewsCache>;
  save(cache: NewsCache): Promise<void>;
}

export interface MergeOptions {
  keepDays?: number;
  maxEntries?: number;
}

/**
 * Merges fresh entries into the cache by URL. A fresh entry replaces the stored one, but keeps the
 * stored date when the feed gives none; an entry with no date anywhere gets `now`. Stored entries
 * with no date and entries older than `keepDays` are dropped; newest first, at most `maxEntries`.
 */
export function mergeNews(
  old: FeedEntry[],
  fresh: FeedEntry[],
  now: Date,
  opts: MergeOptions = {},
): FeedEntry[] {
  const keepMs = (opts.keepDays ?? NEWS_KEEP_DAYS) * DAY_MS;
  const max = opts.maxEntries ?? NEWS_MAX_ENTRIES;
  const byUrl = new Map<string, FeedEntry>();
  for (const e of old) byUrl.set(e.url, e);
  for (const e of fresh) {
    const publishedAt = e.publishedAt ?? byUrl.get(e.url)?.publishedAt ?? now;
    byUrl.set(e.url, { ...e, publishedAt });
  }
  return [...byUrl.values()]
    .filter((e) => e.publishedAt !== undefined && now.getTime() - e.publishedAt.getTime() <= keepMs)
    .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
    .slice(0, max);
}

/** Whether a full refresh is due: never done, or older than `NEWS_STALE_MS`. */
export function isNewsStale(cache: NewsCache, now: Date): boolean {
  if (!cache.fetchedAt) return true;
  const t = Date.parse(cache.fetchedAt);
  return Number.isNaN(t) || now.getTime() - t > NEWS_STALE_MS;
}

/** Sources News actually reads: turned on and of a readable type. */
export function readableSources(sources: Source[]): Source[] {
  return sources.filter((s) => s.enabled && Source.readable.has(s.type));
}

export interface RefreshOptions {
  reader: FeedReader;
  sources: Source[];
  now: Date;
  /** Read only this source (right after adding it); `fetchedAt` stays as it was. */
  only?: string;
  mergeOptions?: MergeOptions;
}

export interface RefreshResult {
  cache: NewsCache;
  /** URLs that were not in the cache before. */
  added: number;
}

/**
 * Reads the sources in parallel; one failing source does not stop the others. Success clears the
 * source's error, failure stores its message.
 */
export async function refreshNews(cache: NewsCache, opts: RefreshOptions): Promise<RefreshResult> {
  const targets = readableSources(opts.sources).filter(
    (s) => opts.only === undefined || s.id === opts.only,
  );
  const errors = { ...cache.errors };
  const fresh: FeedEntry[] = [];
  await Promise.all(
    targets.map(async (s) => {
      try {
        fresh.push(...(await opts.reader.read(s)));
        delete errors[s.id];
      } catch (e) {
        errors[s.id] = e instanceof Error ? e.message : String(e);
      }
    }),
  );
  const known = new Set(cache.entries.map((e) => e.url));
  const entries = mergeNews(cache.entries, fresh, opts.now, opts.mergeOptions);
  const next: NewsCache = { ...cache, entries, errors };
  if (opts.only === undefined) next.fetchedAt = opts.now.toISOString();
  return { cache: next, added: entries.filter((e) => !known.has(e.url)).length };
}

/** Entries of the period, newest first (the order the Digester expects). */
export function entriesForPeriod(
  entries: FeedEntry[],
  period: DigestPeriod,
  now: Date,
): FeedEntry[] {
  return withinPeriod(entries, period, now).sort(
    (a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0),
  );
}

/** Replaces the digest of the same period, keeps the others. */
export function withDigest(cache: NewsCache, digest: Digest): NewsCache {
  return {
    ...cache,
    digests: [...cache.digests.filter((d) => d.period !== digest.period), digest],
  };
}

export interface MakeDigestOptions {
  llm: Llm;
  period: DigestPeriod;
  language: string;
  sources: Source[];
  now: Date;
}

/** Digest of the period over the cached entries; `null` (no Llm call) when the period is empty. */
export async function makeDigest(
  cache: NewsCache,
  o: MakeDigestOptions,
): Promise<NewsCache | null> {
  const sourceNames = Object.fromEntries(o.sources.map((s) => [s.id, s.name]));
  const used = entriesForPeriod(cache.entries, o.period, o.now);
  const digest = await new Digester({ llm: o.llm, now: () => o.now }).run(used, o.period, {
    sourceNames,
    language: o.language,
  });
  return digest ? withDigest(cache, digest) : null;
}

// ───────────────────────────────────────────────────────────── cache JSON

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const PERIODS = new Set<string>(["hours4", "day", "week", "month"]);

function entryFromJson(j: unknown): FeedEntry | null {
  if (!isRecord(j)) return null;
  if (typeof j.sourceId !== "string" || typeof j.title !== "string" || typeof j.url !== "string")
    return null;
  const e: FeedEntry = {
    sourceId: j.sourceId,
    title: j.title,
    url: j.url,
    summary: typeof j.summary === "string" ? j.summary : "",
  };
  if (typeof j.publishedAt === "string") {
    const d = new Date(j.publishedAt);
    if (!Number.isNaN(d.getTime())) e.publishedAt = d;
  }
  if (typeof j.author === "string") e.author = j.author;
  if (typeof j.image === "string") e.image = j.image;
  return e;
}

function digestFromJson(j: unknown): Digest | null {
  if (!isRecord(j) || typeof j.period !== "string" || !PERIODS.has(j.period)) return null;
  if (typeof j.generatedAt !== "string" || !Array.isArray(j.sections)) return null;
  const sections: Digest["sections"] = [];
  for (const s of j.sections) {
    if (!isRecord(s) || typeof s.title !== "string" || !Array.isArray(s.points)) continue;
    const points = s.points.flatMap((p) =>
      isRecord(p) && typeof p.text === "string"
        ? [
            {
              text: p.text,
              refs: Array.isArray(p.refs)
                ? p.refs.filter((r): r is number => typeof r === "number")
                : [],
            },
          ]
        : [],
    );
    sections.push({ title: s.title, points });
  }
  return {
    period: j.period as DigestPeriod,
    generatedAt: j.generatedAt,
    headline: typeof j.headline === "string" ? j.headline : "",
    sections,
    entryUrls: Array.isArray(j.entryUrls)
      ? j.entryUrls.filter((u): u is string => typeof u === "string")
      : [],
  };
}

/** Cache → JSON-compatible value (dates as ISO strings). */
export function newsCacheToJson(c: NewsCache): Record<string, unknown> {
  return {
    ...(c.fetchedAt ? { fetchedAt: c.fetchedAt } : {}),
    errors: c.errors,
    digests: c.digests,
    entries: c.entries.map((e) => ({
      sourceId: e.sourceId,
      title: e.title,
      url: e.url,
      ...(e.summary ? { summary: e.summary } : {}),
      ...(e.publishedAt ? { publishedAt: e.publishedAt.toISOString() } : {}),
      ...(e.author ? { author: e.author } : {}),
      ...(e.image ? { image: e.image } : {}),
    })),
  };
}

/** Tolerant reader: anything broken gives an empty (or partial) cache, never an exception. */
export function newsCacheFromJson(j: unknown): NewsCache {
  if (!isRecord(j)) return emptyNewsCache();
  const errors: Record<string, string> = {};
  if (isRecord(j.errors))
    for (const [k, v] of Object.entries(j.errors)) if (typeof v === "string") errors[k] = v;
  const cache: NewsCache = {
    entries: Array.isArray(j.entries)
      ? j.entries.flatMap((e) => {
          const x = entryFromJson(e);
          return x ? [x] : [];
        })
      : [],
    errors,
    digests: Array.isArray(j.digests)
      ? j.digests.flatMap((d) => {
          const x = digestFromJson(d);
          return x ? [x] : [];
        })
      : [],
  };
  if (typeof j.fetchedAt === "string") cache.fetchedAt = j.fetchedAt;
  return cache;
}

/** Parses cache text; invalid JSON gives an empty cache. */
export function parseNewsCache(text: string | null): NewsCache {
  if (!text) return emptyNewsCache();
  try {
    return newsCacheFromJson(JSON.parse(text));
  } catch {
    return emptyNewsCache();
  }
}

// ───────────────────────────────────────────────────────────── presets

export interface NewsPreset {
  type: string;
  handle: string;
  name: string;
}

/** Popular sources offered under the list (names are data, not translated). */
export const NEWS_PRESETS: readonly NewsPreset[] = [
  { type: "hackernews", handle: "front_page", name: "Hacker News" },
  { type: "rss", handle: "https://www.theverge.com/rss/index.xml", name: "The Verge" },
  { type: "rss", handle: "https://feeds.arstechnica.com/arstechnica/index", name: "Ars Technica" },
  { type: "subreddit", handle: "LocalLLaMA", name: "r/LocalLLaMA" },
  { type: "rss", handle: "https://www.pravda.com.ua/rss/", name: "Українська правда" },
  { type: "rss", handle: "https://dou.ua/feed/", name: "DOU" },
];

/** Source types the add sheet offers, in order (`site` is read through `rss`). */
export const NEWS_SOURCE_TYPES = [
  "rss",
  "youtube_channel",
  "subreddit",
  "hackernews",
  "tg_channel",
] as const;

/** Presets with no source of the same `type|handle` yet. */
export function availablePresets(sources: Source[]): NewsPreset[] {
  const have = new Set(sources.map((s) => `${s.type}|${s.handle}`));
  return NEWS_PRESETS.filter((p) => !have.has(`${p.type}|${p.handle}`));
}

// ───────────────────────────────────────────────────────────── save to archive

export type SavePlan =
  | { kind: "duplicate"; id: string }
  | { kind: "create"; text: string; note?: string };

/** Duplicate by canonical URL, else the text to store: the title, then the URL. */
export function planSave(
  entry: Pick<FeedEntry, "title" | "url">,
  existing: Item | null,
  sourceName?: string,
): SavePlan {
  if (existing) return { kind: "duplicate", id: existing.id };
  const title = entry.title.trim();
  const text = title && title !== entry.url ? `${title}\n\n${entry.url}` : entry.url;
  return { kind: "create", text, ...(sourceName ? { note: `From ${sourceName}` } : {}) };
}

export type SaveResult = { type: "created" | "duplicate"; id: string };

/** Saves a news entry to the archive unless its canonical URL is already there. */
export async function saveNewsEntry(
  vault: Vault,
  entry: Pick<FeedEntry, "title" | "url">,
  sourceName?: string,
): Promise<SaveResult> {
  const existing = URL.canParse(entry.url)
    ? await vault.findByUrl(canonicalizeUrl(new URL(entry.url)).toString())
    : null;
  const plan = planSave(entry, existing, sourceName);
  if (plan.kind === "duplicate") return { type: "duplicate", id: plan.id };
  const r = await vault.createItem({ text: plan.text, ...(plan.note ? { note: plan.note } : {}) });
  return { type: r.type, id: r.item.id };
}
