/** Визначення джерела за URL (Share-Archive docs/ingestion.md). */

export type Platform =
  | "youtube"
  | "tiktok"
  | "instagram"
  | "pinterest"
  | "reddit"
  | "x"
  | "telegram"
  | "web"
  | "ai_chat"
  | "other";

export type ItemKind =
  | "text"
  | "link"
  | "article"
  | "post"
  | "video"
  | "image"
  | "audio"
  | "file"
  | "answer"
  | "note";

export interface DetectedSource {
  platform: Platform;
  kind: ItemKind;
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/i;
const TRAILING = ".,;:!?)]}»'";

/** Перший http(s) URL у тексті без розділових знаків у кінці. */
export function firstUrl(text: string): URL | null {
  const m = URL_PATTERN.exec(text);
  if (!m) return null;
  let s = m[0];
  while (s.length > 0 && TRAILING.includes(s[s.length - 1] ?? "")) s = s.slice(0, -1);
  return URL.canParse(s) ? new URL(s) : null;
}

/** Текст — це лише один URL. */
export function isBareUrl(text: string): boolean {
  const t = text.trim();
  return firstUrl(t) !== null && !/\s/.test(t) && t.startsWith("http");
}

function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m)\./, "");
}

/**
 * Id поста спільноти YouTube: `/post/<id>`, `/channel/<c>/community?lb=<id>`,
 * `/@handle/community|posts?lb=<id>`. yt-dlp такі пости не завантажує.
 */
export function youtubePostId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host !== "youtube.com" && !host.endsWith(".youtube.com")) return null;
  const s = url.pathname.split("/").filter(Boolean);
  if (s.length >= 2 && s[0] === "post") return s[1] ?? null;
  const lb = url.searchParams.get("lb");
  const last = s[s.length - 1];
  return lb && (last === "community" || last === "posts") ? lb : null;
}

export function detectSource(url: URL): DetectedSource {
  const host = bareHost(url);
  const path = url.pathname;
  const hostIs = (h: string) => host === h || host.endsWith(`.${h}`);

  if (hostIs("youtube.com") || host === "youtu.be") {
    return { platform: "youtube", kind: youtubePostId(url) ? "post" : "video" };
  }
  if (hostIs("tiktok.com")) return { platform: "tiktok", kind: "video" };
  if (hostIs("instagram.com")) {
    return { platform: "instagram", kind: path.startsWith("/reel") ? "video" : "post" };
  }
  if (host.startsWith("pinterest.") || host.includes(".pinterest.") || host === "pin.it") {
    return { platform: "pinterest", kind: "image" };
  }
  if (hostIs("reddit.com") || host === "redd.it") return { platform: "reddit", kind: "post" };
  if (hostIs("x.com") || hostIs("twitter.com")) return { platform: "x", kind: "post" };
  if (host === "t.me" || hostIs("telegram.me")) return { platform: "telegram", kind: "post" };
  if (
    hostIs("chatgpt.com") ||
    hostIs("chat.openai.com") ||
    host === "gemini.google.com" ||
    hostIs("claude.ai") ||
    hostIs("perplexity.ai")
  ) {
    return { platform: "ai_chat", kind: "answer" };
  }
  return { platform: "web", kind: "article" };
}

const DROP_PARAMS = new Set(["fbclid", "gclid", "igshid", "si", "feature", "ref", "ref_src"]);

/** Прибирає трекінгові параметри й фрагмент; схема й хост — у нижньому регістрі. */
export function canonicalizeUrl(url: URL): URL {
  const out = new URL(url.toString());
  out.hash = "";
  for (const key of [...out.searchParams.keys()]) {
    if (key.startsWith("utm_") || DROP_PARAMS.has(key)) out.searchParams.delete(key);
  }
  if ([...out.searchParams.keys()].length === 0) out.search = "";
  return out;
}

/** Відео- й аудіосайти, які бере yt-dlp, крім платформ вище (зберігаються як `web` / `link`). */
const YT_DLP_HOSTS = [
  "vimeo.com",
  "twitch.tv",
  "soundcloud.com",
  "dailymotion.com",
  "facebook.com",
  "fb.watch",
  "bilibili.com",
  "rumble.com",
  "ted.com",
  "coub.com",
  "streamable.com",
  "loom.com",
  "kick.com",
  "bandcamp.com",
  "mixcloud.com",
  "threads.net",
  "threads.com",
  "bsky.app",
  "vk.com",
  "vkvideo.ru",
  "ok.ru",
  "odysee.com",
  "archive.org",
];

/** Чи `fetch` має спершу пробувати yt-dlp; сторінки без відео падають на page fetcher. */
export function prefersYtDlp(url: URL): boolean {
  // Для постів спільноти в yt-dlp немає екстрактора: їх читаємо зі сторінки.
  if (youtubePostId(url)) return false;
  const { platform } = detectSource(url);
  if (["youtube", "tiktok", "instagram", "x", "reddit"].includes(platform)) return true;
  const host = bareHost(url);
  return YT_DLP_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
