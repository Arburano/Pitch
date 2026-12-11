/**
 * Веб-пошук для research і fact-check (порт `providers/web/web_search.dart`)
 * плюс Keenable — пошуковий API для агентів з безкоштовним ключем (100 000 запитів/міс, без картки).
 */
import type { RateLimit, RateLimiter } from "@study/core";
import { BadResponse, InvalidKey, NetworkError, ProviderError, QuotaExceeded } from "./errors";
import { type HttpClient, type HttpResponse, jsonOf } from "./http";
import type { KeySource } from "./llm";
import { clip, plain } from "./text";

export interface WebResult {
  title: string;
  url: string;
  /** Id провайдера: `keenable`, `wikipedia`, `hackernews`, `reddit`. */
  source: string;
  snippet: string;
  publishedAt?: Date;
}

export interface WebSearch {
  /** Id провайдера, він же ключ rate limiter-а. */
  readonly id: string;
  /** Кидає `ProviderError`. */
  search(query: string, opts?: { limit?: number; language?: string }): Promise<WebResult[]>;
}

/** Ввічливі бюджети: для безкоштовних API — не опубліковані квоти, для Keenable — 100 000/міс ≈ 3000/день. */
export const WEB_SEARCH_LIMITS: Record<string, RateLimit> = {
  keenable: { perMinute: 60, perDay: 3000 },
  wikipedia: { perMinute: 60, perDay: 5000 },
  hackernews: { perMinute: 60, perDay: 5000 },
  reddit: { perMinute: 10, perDay: 1000 },
};

/** Загальна назва клієнта, без особистих даних. */
export const WEB_USER_AGENT = "LifeOS-Archive/0.1 (personal archive app)";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const date = (v: unknown): Date | undefined => {
  const d = typeof v === "string" || typeof v === "number" ? new Date(v) : undefined;
  return d && !Number.isNaN(d.getTime()) ? d : undefined;
};

/** Спільна обробка статусів: 429 блокує провайдера на хвилину, 5xx — мережа. */
async function call(
  id: string,
  limiter: RateLimiter,
  clock: () => Date,
  send: () => Promise<HttpResponse>,
): Promise<Obj> {
  const wait = limiter.tryAcquire(id);
  if (wait) throw new QuotaExceeded(`${id} budget used up`, wait);
  const res = await send();
  if (res.status === 429) {
    const retry = new Date(clock().getTime() + 60_000);
    limiter.blockUntil(id, retry);
    throw new QuotaExceeded(`${id}: too many requests`, retry);
  }
  if (res.status === 401 || res.status === 403) throw new InvalidKey(`${id}: HTTP ${res.status}`);
  if (res.status >= 500) throw new NetworkError(`${id}: HTTP ${res.status}`);
  if (res.status !== 200) throw new BadResponse(`${id}: HTTP ${res.status}`);
  const j = jsonOf(res);
  if (!isObj(j)) throw new BadResponse(`${id}: not a JSON object`);
  return j;
}

interface Deps {
  http: HttpClient;
  limiter: RateLimiter;
  clock?: () => Date;
}

const now = (d: Deps) => d.clock ?? (() => new Date());

/**
 * Keenable (`api.keenable.ai`). З ключем — `POST /v1/search` (`X-API-Key`), без ключа —
 * `POST /v1/search/public` з назвою застосунку (ліміт на IP). Перевищити безкоштовні 100 000
 * запитів не можна випадково: без поповненого балансу API відповідає 402, а не списує гроші.
 */
export class KeenableSearch implements WebSearch {
  readonly id = "keenable";
  constructor(private readonly d: Deps & { apiKey?: KeySource }) {}

  async search(query: string, opts: { limit?: number } = {}): Promise<WebResult[]> {
    const key = (await this.d.apiKey?.()) ?? null;
    const body = JSON.stringify({ query, max_results: Math.min(50, Math.max(1, opts.limit ?? 5)) });
    const j = await call(this.id, this.d.limiter, now(this.d), () =>
      this.d.http.request({
        method: "POST",
        url: `https://api.keenable.ai/v1/search${key ? "" : "/public"}`,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": WEB_USER_AGENT,
          ...(key ? { "X-API-Key": key } : { "X-Keenable-Title": "LifeOS Archive" }),
        },
        body,
        timeoutMs: 20_000,
      }),
    ).catch((e: unknown) => {
      if (e instanceof BadResponse && e.message.endsWith("402"))
        throw new QuotaExceeded(
          "keenable: free monthly requests used up",
          nextMonth(now(this.d)()),
        );
      throw e;
    });
    return parseKeenable(j);
  }
}

function nextMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

export function parseKeenable(j: Obj): WebResult[] {
  const results = Array.isArray(j.results) ? j.results : [];
  return results.filter(isObj).flatMap((r) => {
    const url = str(r.url);
    if (!url) return [];
    const out: WebResult = {
      title: str(r.title) ?? url,
      url,
      source: "keenable",
      snippet: clip(plain(str(r.snippet) ?? ""), 1200),
    };
    const published = date(r.published_at);
    if (published) out.publishedAt = published;
    return [out];
  });
}

/** Вступи статей Вікіпедії через MediaWiki API. */
export class WikipediaSearch implements WebSearch {
  readonly id = "wikipedia";
  constructor(private readonly d: Deps) {}

  async search(query: string, opts: { limit?: number; language?: string } = {}) {
    const lang = /^[a-z]{2,3}$/.test(opts.language ?? "") ? (opts.language as string) : "en";
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "search",
      gsrsearch: query,
      gsrlimit: String(opts.limit ?? 5),
      prop: "extracts|info",
      exintro: "1",
      explaintext: "1",
      exchars: "1200",
      inprop: "url",
      origin: "*",
    });
    const j = await call(this.id, this.d.limiter, now(this.d), () =>
      this.d.http.request({
        url: `https://${lang}.wikipedia.org/w/api.php?${params}`,
        headers: { "User-Agent": WEB_USER_AGENT, Accept: "application/json" },
        timeoutMs: 20_000,
      }),
    );
    return parseWikipedia(j);
  }
}

export function parseWikipedia(j: Obj): WebResult[] {
  const pages = isObj(j.query) && Array.isArray(j.query.pages) ? j.query.pages : [];
  return pages
    .filter(isObj)
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    .flatMap((p) => {
      const url = str(p.fullurl);
      const title = str(p.title);
      if (!url || !title) return [];
      return [
        { title, url, source: "wikipedia", snippet: clip((str(p.extract) ?? "").trim(), 1200) },
      ];
    });
}

/** Історії Hacker News через Algolia. */
export class HackerNewsSearch implements WebSearch {
  readonly id = "hackernews";
  constructor(private readonly d: Deps) {}

  async search(query: string, opts: { limit?: number } = {}) {
    const params = new URLSearchParams({
      query,
      tags: "story",
      hitsPerPage: String(opts.limit ?? 5),
    });
    const j = await call(this.id, this.d.limiter, now(this.d), () =>
      this.d.http.request({
        url: `https://hn.algolia.com/api/v1/search?${params}`,
        headers: { "User-Agent": WEB_USER_AGENT, Accept: "application/json" },
        timeoutMs: 20_000,
      }),
    );
    const hits = Array.isArray(j.hits) ? j.hits : [];
    return hits.filter(isObj).flatMap((h) => (str(h.title) ? [parseHnHit(h)] : []));
  }
}

export function parseHnHit(h: Obj): WebResult {
  const text = plain(str(h.story_text));
  const parts = [
    h.points != null ? `${h.points} points` : "",
    h.num_comments != null ? `${h.num_comments} comments` : "",
    text ? clip(text, 600) : "",
  ].filter(Boolean);
  const out: WebResult = {
    title: str(h.title) ?? "",
    url: str(h.url) ?? `https://news.ycombinator.com/item?id=${String(h.objectID)}`,
    source: "hackernews",
    snippet: parts.join(" · "),
  };
  const published = date(h.created_at);
  if (published) out.publishedAt = published;
  return out;
}

/** Пости Reddit через публічний `search.json`. */
export class RedditSearch implements WebSearch {
  readonly id = "reddit";
  constructor(private readonly d: Deps) {}

  async search(query: string, opts: { limit?: number } = {}) {
    const params = new URLSearchParams({
      q: query,
      limit: String(opts.limit ?? 5),
      sort: "relevance",
      t: "year",
      raw_json: "1",
    });
    const j = await call(this.id, this.d.limiter, now(this.d), () =>
      this.d.http.request({
        url: `https://www.reddit.com/search.json?${params}`,
        headers: { "User-Agent": WEB_USER_AGENT, Accept: "application/json" },
        timeoutMs: 20_000,
      }),
    );
    return parseRedditListing(j);
  }
}

export function parseRedditListing(j: Obj): WebResult[] {
  const children = isObj(j.data) && Array.isArray(j.data.children) ? j.data.children : [];
  return children.filter(isObj).flatMap((c) => {
    if (!isObj(c.data)) return [];
    const d = c.data;
    const self = (str(d.selftext) ?? "").trim();
    const out: WebResult = {
      title: str(d.title) ?? "",
      url: `https://www.reddit.com${str(d.permalink) ?? ""}`,
      source: "reddit",
      snippet: [
        `r/${String(d.subreddit)}`,
        d.score != null ? `${d.score} points` : "",
        self ? clip(self, 600) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    };
    if (typeof d.created_utc === "number") out.publishedAt = new Date(d.created_utc * 1000);
    return [out];
  });
}

/**
 * Пошук по кількох провайдерах по черзі (Keenable першим), без дублів за URL.
 * Помилка одного провайдера (ліміт, мережа) не зупиняє решту.
 */
export async function searchAll(
  providers: WebSearch[],
  query: string,
  opts: { limit?: number; language?: string } = {},
): Promise<{ results: WebResult[]; errors: { source: string; error: ProviderError }[] }> {
  const results: WebResult[] = [];
  const errors: { source: string; error: ProviderError }[] = [];
  const seen = new Set<string>();
  for (const p of providers) {
    try {
      for (const r of await p.search(query, opts)) {
        if (seen.has(r.url)) continue;
        seen.add(r.url);
        results.push(r);
      }
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      errors.push({ source: p.id, error: e });
    }
  }
  return { results, errors };
}
