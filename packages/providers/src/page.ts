import { parseHTML } from "linkedom";
import { BadResponse, NetworkError } from "./errors";
import type { HttpClient } from "./http";
import { plain } from "./text";

/** Що сторінка каже про себе, плюс її основний текст. */
export interface FetchedPage {
  /** URL після переадресацій. */
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  publishedAt?: Date;
  imageUrl?: string;
  /** Основний текст як легкий Markdown: `##` заголовки, `-` пункти, `>` цитати. */
  text: string;
}

/** `content.md`: назва, далі текст (або опис, якщо читабельного тексту немає). */
export function pageToMarkdown(page: FetchedPage): string {
  const lines: string[] = [];
  if (page.title) lines.push(`# ${page.title}`, "");
  const meta = [page.siteName, page.author].filter(Boolean).join(" · ");
  if (meta) lines.push(meta, "");
  let body = page.text.trim().length >= 200 ? page.text : (page.description ?? page.text);
  // Сторінки повторюють назву першим заголовком.
  if (page.title && body.startsWith(`## ${page.title}`))
    body = body.slice(`## ${page.title}`.length);
  lines.push(body.trim());
  return lines.join("\n").trim();
}

/** Чи дала сторінка щось варте збереження (а не стіну входу). */
export function readable(page: FetchedPage): boolean {
  return (
    page.text.trim().length >= 80 ||
    (page.description?.trim().length ?? 0) >= 20 ||
    page.imageUrl !== undefined
  );
}

/** Мобільний браузер: багато сайтів віддають невідомим клієнтам порожню оболонку. Даних користувача немає. */
export const DESKTOP_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

export const MAX_PAGE_BYTES = 5 * 1024 * 1024;

export class PageFetcher {
  constructor(private readonly http: HttpClient) {}

  async fetch(url: string): Promise<FetchedPage> {
    const { html, finalUrl } = await this.fetchHtml(url);
    return extractPage(html, finalUrl);
  }

  /** Розкодований HTML і URL після переадресацій. `NetworkError` офлайн, `BadResponse` для HTTP-помилок і не-HTML. */
  async fetchHtml(
    url: string,
    headers: Record<string, string> = {},
  ): Promise<{ html: string; finalUrl: string }> {
    const res = await this.http.request({
      url,
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "uk,en;q=0.8",
        ...headers,
      },
      timeoutMs: 30_000,
      maxBytes: MAX_PAGE_BYTES,
    });
    const host = URL.canParse(url) ? new URL(url).host : url;
    if (res.status >= 400) throw new BadResponse(`HTTP ${res.status} from ${host}`);
    const type = res.header("content-type") ?? "";
    if (type !== "" && !type.includes("html") && !type.includes("xml")) {
      throw new BadResponse(`Not a web page (${type})`);
    }
    return { html: decodeHtml(res.bytes, type), finalUrl: res.url };
  }

  /** Завантажує картинку (`og:image`). `null`, якщо це не картинка або вона завелика. */
  async downloadImage(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    try {
      const res = await this.http.request({
        url,
        headers: { "User-Agent": BROWSER_USER_AGENT },
        timeoutMs: 30_000,
      });
      const type = res.header("content-type") ?? "";
      if (res.status >= 400 || !type.startsWith("image/") || res.bytes.length > MAX_PAGE_BYTES)
        return null;
      return { bytes: res.bytes, mime: type.split(";")[0]?.trim() ?? type };
    } catch (e) {
      if (e instanceof NetworkError) return null;
      throw e;
    }
  }
}

/** Кодування з заголовка або `<meta charset>`; UTF-8 за замовчуванням. */
export function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const declared =
    /charset=["']?([\w-]+)/i.exec(`${contentType} ${head}`)?.[1]?.toLowerCase() ?? "utf-8";
  const label =
    declared === "cp1251" ? "windows-1251" : declared === "latin1" ? "iso-8859-1" : declared;
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

// ─────────────────────────────────────────────── вилучення тексту

const DROP = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "button",
  "select",
  "input",
  "dialog",
  "figure",
  "picture",
  "video",
  "audio",
];

/** Слова класів чи id «обгортки» сторінки — як цілі слова, тож `mwNav0` у Вікіпедії не рахується. */
const NOISE =
  /(^|[\s_-])(comments?|share|sharing|social|related|promo|ads?|advert\w*|banner|cookies?|subscribe|newsletter|sidebar|breadcrumbs?|footer|header|menu|nav|navbar|navigation|popup|modal)($|[\s_-])/i;

const KEEP = new Set([
  "body",
  "html",
  "main",
  "article",
  "p",
  "li",
  "blockquote",
  "pre",
  "h1",
  "h2",
  "h3",
  "h4",
]);

const INLINE = new Set([
  "a",
  "b",
  "i",
  "em",
  "strong",
  "span",
  "code",
  "small",
  "sup",
  "sub",
  "mark",
  "abbr",
  "cite",
  "q",
  "u",
  "s",
  "time",
  "br",
  "img",
  "label",
]);

const textOf = (e: Element | null | undefined) =>
  (e?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Метадані з `<meta>` і основний текст: елемент, чиї абзаци містять найбільше тексту. */
export function extractPage(source: string, url: string): FetchedPage {
  const { document } = parseHTML(
    source.includes("<html") ? source : `<html><body>${source}</body></html>`,
  );
  const metas = [...document.querySelectorAll("meta")];
  const meta = (keys: string[]): string | undefined => {
    for (const k of keys) {
      for (const el of metas) {
        const name = el.getAttribute("property") ?? el.getAttribute("name");
        if (name?.toLowerCase() !== k) continue;
        const v = el.getAttribute("content")?.trim();
        if (v) return plain(v);
      }
    }
    return undefined;
  };

  const title = meta(["og:title", "twitter:title"]) ?? textOf(document.querySelector("title"));
  const published = meta([
    "article:published_time",
    "og:published_time",
    "datepublished",
    "pubdate",
  ]);
  const timeTag = document.querySelector("time[datetime]")?.getAttribute("datetime") ?? undefined;
  const image = meta(["og:image", "og:image:url", "twitter:image"]);
  const description = meta(["og:description", "description", "twitter:description"]);
  const siteName = meta(["og:site_name", "application-name"]);
  const author = meta(["author", "article:author", "twitter:creator"]);

  for (const el of [...document.querySelectorAll(DROP.join(","))]) el.remove();
  for (const el of [...document.querySelectorAll("[class], [id]")]) {
    if (KEEP.has(el.localName)) continue;
    const key = `${el.getAttribute("class") ?? ""} ${el.getAttribute("id") ?? ""}`;
    if (NOISE.test(key) && textOf(el).length < 600) el.remove();
  }

  const root = mainElement(document);
  let text = root ? markdown(root) : "";
  if (text.length > 100_000) text = `${text.slice(0, 100_000)}…`;

  const publishedAt = parseDate(published ?? timeTag);
  const page: FetchedPage = { url, text };
  if (title) page.title = title;
  if (description) page.description = description;
  if (siteName) page.siteName = siteName;
  if (author) page.author = author;
  if (publishedAt) page.publishedAt = publishedAt;
  if (image) page.imageUrl = URL.canParse(image, url) ? new URL(image, url).toString() : image;
  return page;
}

function parseDate(s: string | undefined): Date | undefined {
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * Кожен абзац додає свою довжину (за вирахуванням посилань) усім предкам. Предок отримує цю суму,
 * помножену на частку свого тексту в абзацах: стаття перемагає і окремий розділ, і всю сторінку з меню.
 */
function mainElement(document: Document): Element | null {
  const sums = new Map<Element, number>();
  for (const p of document.querySelectorAll("p, pre, blockquote")) {
    const t = textOf(p);
    if (t.length < 25) continue;
    let links = 0;
    for (const a of p.querySelectorAll("a")) links += textOf(a).length;
    const score = t.length * (1 - links / t.length);
    for (let e = p.parentElement; e; e = e.parentElement) sums.set(e, (sums.get(e) ?? 0) + score);
  }
  let best: Element | null = null;
  let bestScore = 0;
  for (const [el, sum] of sums) {
    if (sum < 150) continue;
    const total = textOf(el).length;
    if (total === 0) continue;
    let score = sum * Math.min(1, Math.max(0, sum / total));
    if (el.localName === "article" || el.localName === "main") score *= 1.1;
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best ?? document.body;
}

function markdown(root: Element): string {
  const out: string[] = [];
  const walk = (el: Element) => {
    for (const c of el.children) {
      const tag = c.localName;
      const t = () => textOf(c);
      if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
        if (t()) out.push(`## ${t()}`);
      } else if (tag === "p" || tag === "pre") {
        if (t()) out.push(t());
      } else if (tag === "blockquote") {
        if (t()) out.push(`> ${t()}`);
      } else if (tag === "li") {
        if (t()) out.push(`- ${t()}`);
      } else if (!INLINE.has(tag)) {
        const before = out.length;
        walk(c);
        // Обгортка з текстом, але без блочних дітей.
        if (out.length === before && t().length >= 40) out.push(t());
      }
    }
  };
  walk(root);
  // Точні повтори (меню чи підписи, відрендерені двічі) згортаються.
  return [...new Set(out)].join("\n\n");
}

// ─────────────────────────────────────────────── Instagram embed (без сесії)

/** `instagram.com/p|reel|tv/<code>/embed/captioned/`: фото-пости без входу Instagram показує лише тут. */
export function instagramEmbed(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const u = new URL(url);
  if (!u.hostname.toLowerCase().endsWith("instagram.com")) return null;
  const s = u.pathname.split("/").filter(Boolean);
  const i = s.findIndex((x) => x === "p" || x === "reel" || x === "tv");
  const code = i >= 0 ? s[i + 1] : undefined;
  return code ? `https://www.instagram.com/p/${code}/embed/captioned/` : null;
}

/** Підпис, автор і картинка зі сторінки Instagram embed. */
export function extractInstagramEmbed(source: string, url: string): FetchedPage {
  const { document } = parseHTML(source);
  let image = document.querySelector("img.EmbeddedMediaImage")?.getAttribute("src") ?? undefined;
  const user =
    document.querySelector(".UsernameText")?.textContent?.trim() ||
    document.querySelector(".CaptionUsername")?.textContent?.trim() ||
    undefined;
  let caption: string | undefined;
  const cap = document.querySelector(".Caption");
  if (cap) {
    for (const e of [...cap.querySelectorAll(".CaptionUsername, .CaptionComments")]) e.remove();
    for (const br of [...cap.querySelectorAll("br")]) br.replaceWith(document.createTextNode("\n"));
    caption = (cap.textContent ?? "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n");
  }
  // Новіші embed несуть пост як (екранований) JSON.
  const json = source.replaceAll('\\"', '"').replaceAll("\\/", "/");
  image ??= /"display_url":"([^"]+)"/.exec(json)?.[1];
  if (!caption) {
    const m = /"edge_media_to_caption":\{"edges":\[\{"node":\{"text":"((?:[^"\\]|\\.)*)"/.exec(
      json,
    );
    if (m?.[1] !== undefined) {
      try {
        caption = JSON.parse(`"${m[1]}"`) as string;
      } catch {
        caption = m[1];
      }
    }
  }
  const text = caption ?? "";
  const page: FetchedPage = {
    url,
    title: user ? `Instagram: ${user}` : "Instagram",
    siteName: "Instagram",
    text,
  };
  if (user) page.author = user;
  if (text) page.description = text;
  if (image) page.imageUrl = image;
  return page;
}
