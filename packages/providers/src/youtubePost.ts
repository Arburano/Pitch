/**
 * Пости спільноти YouTube (`youtube.com/post/<id>`): yt-dlp їх не підтримує
 * («This channel does not have a … tab»), тому пост читається з `ytInitialData` сторінки.
 * Перенесено з `downloaders/youtube_post.dart` Share-Archive.
 */

export interface YoutubePost {
  id: string;
  author?: string;
  /** Текст з повними посиланнями (на сторінці YouTube їх скорочує). */
  text?: string;
  /** Як показує YouTube («1 day ago»): точної дати сторінка не дає. */
  published?: string;
  /** Найбільша версія кожної картинки. */
  images: string[];
  videoId?: string;
  videoTitle?: string;
  poll: string[];
}

type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (v: Json): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export const youtubePostTitle = (p: YoutubePost) =>
  p.author ? `YouTube: ${p.author}` : "YouTube post";

/** Пост у HTML сторінки (десктоп чи мобільна) або null (пост видалено, сторінка згоди). */
export function parseYoutubePost(html: string): YoutubePost | null {
  const data = youtubeInitialData(html);
  const r = find(data, "backstagePostRenderer");
  if (!isObj(r)) return null;
  const attachment = r.backstageAttachment;
  const video = find(attachment, "videoRenderer");
  const post: YoutubePost = {
    id: String(r.postId ?? ""),
    images: findAll(attachment, "backstageImageRenderer")
      .map(largest)
      .filter((u): u is string => u !== null),
    poll: findAll(attachment, "pollRenderer")
      .flatMap((p) => (Array.isArray(p.choices) ? p.choices : []))
      .map((c) => (isObj(c) ? nonEmpty(text(c.text)) : undefined))
      .filter((c): c is string => c !== undefined),
  };
  const author = nonEmpty(text(r.authorText));
  const body = nonEmpty(text(r.contentText, true));
  const published = nonEmpty(text(r.publishedTimeText));
  if (author) post.author = author;
  if (body) post.text = body;
  if (published) post.published = published;
  if (isObj(video) && typeof video.videoId === "string") {
    post.videoId = video.videoId;
    const title = nonEmpty(text(video.title));
    if (title) post.videoTitle = title;
  }
  const empty = !post.text && post.images.length === 0 && !post.videoId && post.poll.length === 0;
  return empty ? null : post;
}

/** `content.md` поста. */
export function youtubePostMarkdown(post: YoutubePost): string {
  const lines = [
    `# ${youtubePostTitle(post)}`,
    "",
    ["YouTube", post.published].filter(Boolean).join(" · "),
    "",
  ];
  if (post.text) lines.push(post.text.trim(), "");
  if (post.videoId) {
    lines.push(
      `${post.videoTitle ?? "Video"}: https://www.youtube.com/watch?v=${post.videoId}`,
      "",
    );
  }
  if (post.poll.length > 0) lines.push("Poll:", ...post.poll.map((c) => `- ${c}`));
  return lines.join("\n").trim();
}

/** `ytInitialData`: JSON-літерал на десктопі, JS-рядок з `\xNN` на мобільній версії. */
export function youtubeInitialData(html: string): Json {
  const m = /ytInitialData\s*=\s*/.exec(html);
  if (!m) return null;
  const i = m.index + m[0].length;
  try {
    const c = html[i];
    if (c === "'" || c === '"') return JSON.parse(jsString(html, i));
    if (c !== "{") return null;
    const end = objectEnd(html, i);
    return end < 0 ? null : JSON.parse(html.slice(i, end));
  } catch {
    return null;
  }
}

const ESCAPES: Record<string, string> = {
  n: "\n",
  t: "\t",
  r: "\r",
  b: "\b",
  f: "\f",
  v: "\v",
  "0": "\0",
};

function jsString(s: string, start: number): string {
  const quote = s[start];
  let out = "";
  let i = start + 1;
  while (i < s.length && s[i] !== quote) {
    const c = s[i] as string;
    if (c !== "\\" || i + 1 >= s.length) {
      out += c;
      i++;
      continue;
    }
    const n = s[i + 1] as string;
    if (n === "x") {
      out += String.fromCharCode(Number.parseInt(s.slice(i + 2, i + 4), 16));
      i += 4;
    } else if (n === "u") {
      out += String.fromCharCode(Number.parseInt(s.slice(i + 2, i + 6), 16));
      i += 6;
    } else {
      out += ESCAPES[n] ?? n;
      i += 2;
    }
  }
  if (i >= s.length) throw new SyntaxError("Unterminated string");
  return out;
}

function objectEnd(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

function find(node: Json, key: string): Json {
  if (Array.isArray(node)) {
    for (const v of node) {
      const r = find(v, key);
      if (r !== undefined) return r;
    }
  } else if (isObj(node)) {
    if (key in node) return node[key];
    for (const v of Object.values(node)) {
      const r = find(v, key);
      if (r !== undefined) return r;
    }
  }
  return undefined;
}

function findAll(node: Json, key: string, out: Obj[] = []): Obj[] {
  if (Array.isArray(node)) for (const v of node) findAll(v, key, out);
  else if (isObj(node)) {
    for (const [k, v] of Object.entries(node)) {
      if (k === key && isObj(v)) out.push(v);
      else findAll(v, key, out);
    }
  }
  return out;
}

/** `simpleText` або склеєні `runs`; з `links` скорочені посилання замінено на справжні. */
function text(t: Json, links = false): string | undefined {
  if (!isObj(t)) return undefined;
  if (typeof t.simpleText === "string") return t.simpleText;
  if (!Array.isArray(t.runs)) return undefined;
  return t.runs
    .filter(isObj)
    .map((r) => (links ? linkTarget(r) : undefined) ?? String(r.text ?? ""))
    .join("");
}

/** Зовнішнє посилання run-а; YouTube загортає їх у `youtube.com/redirect?q=<url>`. */
function linkTarget(run: Obj): string | undefined {
  const nav = run.navigationEndpoint;
  if (!isObj(nav)) return undefined;
  const endpoint = nav.urlEndpoint;
  const raw = isObj(endpoint) ? endpoint.url : find(nav, "url");
  if (typeof raw !== "string" || !raw.startsWith("http") || !URL.canParse(raw)) return undefined;
  const u = new URL(raw);
  if (u.pathname === "/redirect") return u.searchParams.get("q") ?? undefined;
  return raw;
}

function largest(image: Obj): string | null {
  const thumbs = find(image, "thumbnails");
  if (!Array.isArray(thumbs)) return null;
  let best: Obj | null = null;
  for (const t of thumbs.filter(isObj)) {
    if (!best || Number(t.width ?? 0) >= Number(best.width ?? 0)) best = t;
  }
  const url = best?.url;
  if (typeof url !== "string") return null;
  return url.startsWith("//") ? `https:${url}` : url;
}

const nonEmpty = (s: string | undefined) => (s && s.trim() !== "" ? s : undefined);
