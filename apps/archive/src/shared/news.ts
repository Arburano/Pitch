import { RateLimiter } from "@study/core";
import {
  emptyNewsCache,
  type NewsCache,
  type NewsCacheStore,
  newsCacheToJson,
  parseNewsCache,
} from "@study/inbox";
import {
  type FeedEntry,
  type FeedReader,
  type FetchedPage,
  feedLimits,
  HttpFeedReader,
  type Llm,
  MissingKey,
  PageFetcher,
} from "@study/providers";
import type { ArchivePlatform } from "../platform";
import { dateLabel, dayLabel } from "./feed";
import { LocalCounterStore, makeLlm, type Prefs } from "./processing";

export const NEWS_CACHE_KEY = "archive.news";

/** Кеш новин у `localStorage` цього пристрою (не в `Inbox/`, не синхронізується). */
export function localNewsStore(
  storage: Pick<globalThis.Storage, "getItem" | "setItem"> | undefined = globalThis.localStorage,
): NewsCacheStore & { read(): NewsCache } {
  const read = () => parseNewsCache(storage?.getItem(NEWS_CACHE_KEY) ?? null);
  return {
    read,
    load: async () => read(),
    async save(cache) {
      storage?.setItem(NEWS_CACHE_KEY, JSON.stringify(newsCacheToJson(cache)));
    },
  };
}

export { emptyNewsCache };

/** Звідки брати мережу: у браузері (mock) — фальшивий http без мережі. */
async function httpFor(p: ArchivePlatform) {
  return p.mock ? (await import("../platform/mock")).mockNewsHttp() : p.http;
}

export async function newsReader(p: ArchivePlatform): Promise<FeedReader> {
  const limiter = new RateLimiter(feedLimits, new LocalCounterStore("archive.counters."));
  return new HttpFeedReader(limiter, await httpFor(p));
}

export async function newsPages(p: ArchivePlatform): Promise<PageFetcher> {
  return new PageFetcher(await httpFor(p));
}

/** Модель дайджесту: Gemini з ключа платформи; у браузері — підставна. Без ключа — `MissingKey`. */
export async function newsLlm(p: ArchivePlatform, prefs: Prefs): Promise<Llm> {
  if (p.mock) return (await import("../platform/mock")).mockNewsLlm();
  if (!(await p.secrets.get("gemini.key"))) throw new MissingKey("Gemini key is not set");
  return makeLlm(p, prefs);
}

export interface ReaderContent {
  title: string;
  meta: string;
  image?: string;
  /** Markdown-подібний текст статті. */
  body: string;
}

/** Мінімум символів, з яких текст сторінки вважається статтею (інакше — довший опис із фіду). */
export const READER_MIN_BODY = 200;

/**
 * Що показати в рідері. Без сторінки (поки вантажиться чи помилка) — назва й опис із фіду.
 * Рядок `## {назва}` на початку тексту знімається; короткий текст (<200) замінюється довшим
 * описом із фіду, інакше описом сторінки.
 */
export function readerContent(
  entry: FeedEntry,
  sourceName: string,
  page: FetchedPage | null,
  locale: string,
): ReaderContent {
  const date = (page?.publishedAt ?? entry.publishedAt)?.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const author = page?.author ?? entry.author;
  const meta = [page?.siteName ?? sourceName, author, date].filter(Boolean).join(" · ");
  const image = page?.imageUrl ?? entry.image;
  const base = { title: page?.title?.trim() || entry.title, meta, ...(image ? { image } : {}) };
  if (!page) return { ...base, body: entry.summary };

  let body = page.text.trim();
  for (const t of [entry.title, page.title ?? ""]) {
    if (t && body.startsWith(`## ${t}`)) body = body.slice(`## ${t}`.length).trim();
  }
  if (body.length < READER_MIN_BODY) {
    const summary = entry.summary.trim();
    const description = page.description?.trim() ?? "";
    if (summary.length > body.length) body = summary;
    else if (description.length > body.length) body = description;
  }
  return { ...base, body };
}

/** Мова дайджесту — мова інтерфейсу. */
export const digestLanguage = (locale: string): string => (locale === "en" ? "en" : "uk");

export interface NewsDay {
  key: string;
  label: string;
  date: string;
  entries: FeedEntry[];
}

const localDayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Записи (найновіші першими) по локальних днях, як стрічка «Вхідні». */
export function groupNewsByDay(
  entries: FeedEntry[],
  now: Date,
  locale: string,
  words: { today: string; yesterday: string },
): NewsDay[] {
  const days: NewsDay[] = [];
  for (const e of entries) {
    const at = e.publishedAt;
    if (!at) continue;
    const key = localDayKey(at);
    let day = days[days.length - 1];
    if (day?.key !== key) {
      day = {
        key,
        label: dayLabel(at, now, locale, words),
        date: dateLabel(at, now, locale),
        entries: [],
      };
      days.push(day);
    }
    day.entries.push(e);
  }
  return days;
}

/** Блоки тексту статті: `##` заголовок, `-` список, `>` цитата, решта — абзац. */
export type ReaderBlock =
  | { kind: "heading"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string };

export function readerBlocks(body: string): ReaderBlock[] {
  const out: ReaderBlock[] = [];
  for (const raw of body.split(/\n\s*\n/)) {
    const block = raw.trim();
    if (block === "") continue;
    const lines = block.split("\n").map((l) => l.trim());
    if (lines.every((l) => l.startsWith("- "))) {
      out.push({ kind: "list", items: lines.map((l) => l.slice(2)) });
    } else if (block.startsWith("#")) {
      out.push({ kind: "heading", text: block.replace(/^#+\s*/, "") });
    } else if (lines.every((l) => l.startsWith(">"))) {
      out.push({ kind: "quote", text: lines.map((l) => l.replace(/^>\s?/, "")).join(" ") });
    } else {
      out.push({ kind: "paragraph", text: block });
    }
  }
  return out;
}
