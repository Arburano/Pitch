/**
 * Читання публічних стрічок (порт `providers/feeds/feed_reader.dart`): RSS, Atom (YouTube),
 * превʼю Telegram, Reddit, Hacker News. Лише логіка поверх `HttpClient`; XML розбирає власний
 * толерантний парсер без DOM, тож працює однаково в Node і WebView.
 */
import type { RateLimit, RateLimiter } from "@study/core";
import type { Source } from "@study/vault";
import { XMLParser } from "fast-xml-parser";
import { BadResponse, NetworkError, ProviderError, QuotaExceeded } from "./errors";
import { type HttpClient, jsonOf, textOf } from "./http";
import { clip, decodeEntities, plain } from "./text";
import { parseHnHit, parseRedditListing, WEB_USER_AGENT, type WebResult } from "./web";

/** Бюджети: `feeds` — усі RSS/Atom/t.me; `reddit` і `hackernews` — як у веб-пошуку. */
export const feedLimits: Record<string, RateLimit> = {
  feeds: { perMinute: 30, perDay: 2000 },
  hackernews: { perMinute: 60, perDay: 5000 },
  reddit: { perMinute: 10, perDay: 1000 },
};

export interface FeedEntry {
  sourceId: string;
  title: string;
  url: string;
  summary: string;
  publishedAt?: Date;
  author?: string;
  image?: string;
}

export interface FeedReader {
  /** Кидає `ProviderError`. */
  read(source: Pick<Source, "id" | "type" | "handle">): Promise<FeedEntry[]>;
}

// --- SHA-1 (синхронний, без node:crypto; crypto.subtle асинхронний) ---

function sha1Hex(bytes: Uint8Array): string {
  const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  const len = bytes.length;
  const padded = new Uint8Array((((len + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89 | 0;
  let h2 = 0x98badcfe | 0;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0 | 0;
  const w = new Int32Array(80);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(off + i * 4);
    for (let i = 16; i < 80; i++)
      w[i] = rol((w[i - 3] ?? 0) ^ (w[i - 8] ?? 0) ^ (w[i - 14] ?? 0) ^ (w[i - 16] ?? 0), 1);
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc | 0;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6 | 0;
      }
      const t = (rol(a, 5) + f + e + k + (w[i] ?? 0)) | 0;
      e = d;
      d = c;
      c = rol(b, 30);
      b = a;
      a = t;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Перші 16 hex SHA-1 від UTF-8 `url`: стабільний id запису між оновленнями. */
export function feedEntryId(entry: Pick<FeedEntry, "url">): string {
  return sha1Hex(new TextEncoder().encode(entry.url)).slice(0, 16);
}

export function feedEntryToJson(e: FeedEntry): Record<string, string> {
  return {
    sourceId: e.sourceId,
    title: e.title,
    url: e.url,
    ...(e.summary ? { summary: e.summary } : {}),
    ...(e.publishedAt ? { publishedAt: e.publishedAt.toISOString() } : {}),
    ...(e.author != null ? { author: e.author } : {}),
    ...(e.image != null ? { image: e.image } : {}),
  };
}

export function feedEntryFromJson(j: Record<string, unknown>): FeedEntry {
  for (const k of ["sourceId", "title", "url"] as const)
    if (typeof j[k] !== "string") throw new TypeError(`FeedEntry.${k} must be a string`);
  const out: FeedEntry = {
    sourceId: j.sourceId as string,
    title: j.title as string,
    url: j.url as string,
    summary: typeof j.summary === "string" ? j.summary : "",
  };
  const published = typeof j.publishedAt === "string" ? parseFeedDate(j.publishedAt) : undefined;
  if (published) out.publishedAt = published;
  if (typeof j.author === "string") out.author = j.author;
  if (typeof j.image === "string") out.image = j.image;
  return out;
}

// --- дати ---

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** ISO 8601, інакше RFC 822 (`Sat, 05 Dec 2026 18:30:00 +0200`). */
export function parseFeedDate(s: string | undefined): Date | undefined {
  const t = (s ?? "").trim();
  if (!t) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
    const d = new Date(t);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const m =
    /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(Z|GMT|UTC?|[+-]\d{4})?/.exec(
      t,
    );
  if (!m) return undefined;
  const month = MONTHS.indexOf((m[2] ?? "").toLowerCase());
  if (month < 0) return undefined;
  let offsetMin = 0;
  const zone = m[7];
  if (zone && /^[+-]\d{4}$/.test(zone)) {
    const sign = zone.startsWith("-") ? -1 : 1;
    offsetMin = sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5)));
  }
  const ms =
    Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)) -
    offsetMin * 60_000;
  return Number.isNaN(ms) ? undefined : new Date(ms);
}

// --- XML (fast-xml-parser, MIT): працює в Node і WebView, префікси просторів імен прибираються ---

type XVal = unknown;
type XObj = Record<string, XVal>;
const isXObj = (v: XVal): v is XObj => typeof v === "object" && v !== null && !Array.isArray(v);

const XML = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: true,
  htmlEntities: true,
});

const XML_ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** Усі значення під ключем `name` (масиви розгортаються). */
function kids(n: XObj, name: string): XVal[] {
  const v = n[name];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function deep(n: XVal, name: string, out: XVal[] = []): XVal[] {
  if (Array.isArray(n)) for (const c of n) deep(c, name, out);
  else if (isXObj(n))
    for (const [k, v] of Object.entries(n)) {
      if (k === name) out.push(...(Array.isArray(v) ? v : [v]));
      if (!k.startsWith("@_")) deep(v, name, out);
    }
  return out;
}

/** Текст вузла (CDATA вже злитий з текстом). Уже декодований XML-сутностями один раз. */
function nodeText(v: XVal): string {
  if (typeof v === "string") return v;
  if (isXObj(v) && typeof v["#text"] === "string") return v["#text"];
  return "";
}

const attr = (v: XVal, name: string): string => {
  const a = isXObj(v) ? v[`@_${name}`] : undefined;
  return typeof a === "string" ? a.trim() : "";
};

/** Без тегів і зайвих пробілів; сутності НЕ декодуються вдруге (це вже текст). */
const flat = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const SUMMARY_MAX = 600;

/** Перший непорожній текст серед `names` (прямі діти, потім будь-який нащадок). */
function firstText(n: XObj, names: string[], clean: (s: string) => string): string {
  for (const name of names) {
    for (const v of [...kids(n, name), ...deep(n, name)]) {
      const t = clean(nodeText(v));
      if (t) return t;
    }
  }
  return "";
}

/** RSS 2.0, RSS 1.0 і Atom (включно з YouTube), з будь-якими префіксами. */
export function parseXmlFeed(body: string, sourceId: string): FeedEntry[] {
  const text = body.replace(/^[\uFEFF\s]+/, "");
  let doc: XObj;
  try {
    doc = XML.parse(text) as XObj;
  } catch (e) {
    throw new BadResponse(`Not a feed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const rootKey = Object.keys(doc).find((k) => !k.startsWith("?") && !k.startsWith("#"));
  if (!rootKey || !["rss", "feed", "RDF"].includes(rootKey))
    throw new BadResponse(
      `Not a feed: ${rootKey ? `<${rootKey}>` : clip(text, 60) || "empty body"}`,
    );
  const items = [...deep(doc, "item"), ...deep(doc, "entry")].filter(isXObj);
  const entries: FeedEntry[] = [];
  for (const it of items) {
    const url = entryUrl(it);
    if (!url) continue;
    const entry: FeedEntry = {
      sourceId,
      title: firstText(it, ["title"], flat) || url,
      url,
      summary: clip(
        firstText(it, ["description", "encoded", "summary", "content"], plain),
        SUMMARY_MAX,
      ),
    };
    const published = parseFeedDate(
      firstText(it, ["pubDate", "published", "date", "updated"], (s) => s.trim()),
    );
    if (published) entry.publishedAt = published;
    const authorNode = kids(it, "author")[0];
    const author =
      firstText(it, ["creator"], flat) ||
      (isXObj(authorNode) && authorNode.name !== undefined
        ? flat(nodeText(authorNode.name))
        : flat(nodeText(authorNode)));
    if (author) entry.author = author;
    const image = entryImage(it);
    if (image) entry.image = image;
    entries.push(entry);
  }
  return entries;
}

function entryUrl(it: XObj): string {
  const links = kids(it, "link");
  for (const l of links) {
    const rel = attr(l, "rel");
    const href = attr(l, "href");
    if (href && (!rel || rel === "alternate")) return href;
  }
  for (const l of links) {
    const t = nodeText(l).trim();
    if (t) return t;
  }
  const g = nodeText(kids(it, "guid")[0]).trim();
  return /^https?:\/\//i.test(g) ? g : "";
}

function entryImage(it: XObj): string {
  const thumb = deep(it, "thumbnail")
    .map((n) => attr(n, "url"))
    .find(Boolean);
  if (thumb) return thumb;
  const media = deep(it, "content").find(
    (n) => attr(n, "url") && (attr(n, "medium") === "image" || /^image\//.test(attr(n, "type"))),
  );
  if (media) return attr(media, "url");
  const enc = deep(it, "enclosure").find((n) => attr(n, "url") && /^image\//.test(attr(n, "type")));
  return enc ? attr(enc, "url") : "";
}

// --- HTML-допоміжні ---

export function looksLikeHtml(body: string): boolean {
  const head = body.slice(0, 2000).toLowerCase();
  return head.includes("<html") || head.includes("<!doctype html");
}

/** Перший `<link rel="alternate" type=*rss|atom*>` → абсолютний URL, інакше `null`. */
export function discoverFeed(html: string, pageUrl: string): string | null {
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs: Record<string, string> = {};
    for (const a of (m[1] ?? "").matchAll(XML_ATTR))
      attrs[(a[1] as string).toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    if (!/\balternate\b/i.test(attrs.rel ?? "")) continue;
    if (!/rss|atom/i.test(attrs.type ?? "") || !attrs.href) continue;
    try {
      return new URL(decodeEntities(attrs.href), pageUrl).href;
    } catch {
      // некоректний href — шукаємо далі
    }
  }
  return null;
}

/** Пости з `t.me/s/<name>` від новіших до старіших; пости без тексту пропускаються. */
export function parseTelegram(html: string, channel: string, sourceId: string): FeedEntry[] {
  const starts = [...html.matchAll(/data-post="([^"]+)"/g)];
  const out: FeedEntry[] = [];
  starts.forEach((m, i) => {
    const block = html.slice(m.index, starts[i + 1]?.index ?? html.length);
    const textHtml = /class="[^"]*tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(
      block,
    )?.[1];
    const text = plain((textHtml ?? "").replace(/<br\s*\/?>/gi, " "));
    if (!text) return;
    const first = text.split(/(?<=[.!?])\s/)[0] ?? text;
    const entry: FeedEntry = {
      sourceId,
      title: clip(first, 140),
      url: `https://t.me/${m[1]}`,
      summary: clip(text, SUMMARY_MAX),
      author: `@${channel}`,
    };
    const published = parseFeedDate(/<time[^>]*datetime="([^"]+)"/.exec(block)?.[1]);
    if (published) entry.publishedAt = published;
    const image = /tgme_widget_message_photo_wrap[^>]*background-image:\s*url\('([^']+)'\)/.exec(
      block,
    )?.[1];
    if (image) entry.image = decodeEntities(image);
    out.push(entry);
  });
  return out.reverse();
}

// --- читач ---

const ACCEPT =
  "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5";

const webEntry = (sourceId: string, r: WebResult): FeedEntry => {
  const e: FeedEntry = {
    sourceId,
    title: r.title,
    url: r.url,
    summary: clip(r.snippet, SUMMARY_MAX),
  };
  if (r.publishedAt) e.publishedAt = r.publishedAt;
  return e;
};

export class HttpFeedReader implements FeedReader {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly http: HttpClient,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async read(source: Pick<Source, "id" | "type" | "handle">): Promise<FeedEntry[]> {
    const { id, handle } = source;
    switch (source.type) {
      case "rss":
      case "site":
        return this.readSite(id, /^https?:\/\//i.test(handle) ? handle : `https://${handle}`);
      case "youtube_channel": {
        const url = /^https?:\/\//i.test(handle)
          ? handle
          : `https://www.youtube.com/feeds/videos.xml?channel_id=${handle}`;
        return parseXmlFeed(await this.get("feeds", url), id);
      }
      case "subreddit":
        return this.readSubreddit(id, handle);
      case "hackernews":
        return this.readHackerNews(id);
      case "tg_channel": {
        const name = handle.replace(/^https?:\/\/t\.me\/(s\/)?/i, "").replace(/^@/, "");
        const html = await this.get("feeds", `https://t.me/s/${name}`);
        return parseTelegram(html, name, id);
      }
      default:
        throw new BadResponse(`${source.type} is not readable without Trawl`);
    }
  }

  private async readSite(id: string, url: string): Promise<FeedEntry[]> {
    const body = await this.get("feeds", url);
    if (!looksLikeHtml(body)) return parseXmlFeed(body, id);
    const feed = discoverFeed(body, url);
    if (!feed) throw new BadResponse("No RSS or Atom feed found on this page");
    return parseXmlFeed(await this.get("feeds", feed), id);
  }

  private async readSubreddit(id: string, handle: string): Promise<FeedEntry[]> {
    const name = handle
      .replace(/^https?:\/\/(www\.|old\.)?reddit\.com/i, "")
      .replace(/^\/?r\//i, "")
      .replace(/^\/+|\/+$/g, "");
    const base = `https://www.reddit.com/r/${name}/top`;
    try {
      return parseXmlFeed(await this.get("reddit", `${base}/.rss?t=day`), id);
    } catch (e) {
      if (!(e instanceof BadResponse)) throw e;
    }
    const j = jsonOf(await this.getRaw("reddit", `${base}.json?t=day&limit=25&raw_json=1`));
    if (typeof j !== "object" || j === null || Array.isArray(j))
      throw new BadResponse("reddit: not a JSON object");
    return parseRedditListing(j as Record<string, unknown>).map((r) => webEntry(id, r));
  }

  private async readHackerNews(id: string): Promise<FeedEntry[]> {
    const res = await this.getRaw(
      "hackernews",
      "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30",
    );
    const j = jsonOf(res) as { hits?: unknown } | null;
    const hits = Array.isArray(j?.hits) ? (j.hits as unknown[]) : [];
    return hits.flatMap((h) =>
      typeof h === "object" && h !== null && typeof (h as { title?: unknown }).title === "string"
        ? [webEntry(id, parseHnHit(h as Record<string, unknown>))]
        : [],
    );
  }

  private async get(key: string, url: string): Promise<string> {
    return textOf(await this.getRaw(key, url));
  }

  private async getRaw(key: string, url: string) {
    const wait = this.limiter.tryAcquire(key);
    if (wait) throw new QuotaExceeded(`${key} budget used up`, wait);
    let res: Awaited<ReturnType<HttpClient["request"]>>;
    try {
      res = await this.http.request({
        url,
        headers: { "User-Agent": WEB_USER_AGENT, Accept: ACCEPT },
        timeoutMs: 20_000,
      });
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new NetworkError(e instanceof Error ? e.message : String(e));
    }
    if (res.status === 429) {
      const retry = new Date(this.clock().getTime() + 5 * 60_000);
      this.limiter.blockUntil(key, retry);
      throw new QuotaExceeded(`${key}: too many requests`, retry);
    }
    if (res.status >= 500) throw new NetworkError(`HTTP ${res.status}`);
    if (res.status !== 200) throw new BadResponse(`HTTP ${res.status}`);
    return res;
  }
}
