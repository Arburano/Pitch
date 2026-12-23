import { type AudioFile, DownloadFailed, NetworkError, QuotaExceeded } from "@study/providers";
import {
  basename,
  detectSource,
  extension,
  type FetchedFile,
  join,
  prefersYtDlp,
  type VaultFs,
} from "@study/vault";
import type { VideoDownloader, VideoFetch } from "./fetch";
import { StepCancelled } from "./stepQueue";
import type { VideoSource } from "./transcribe";

/** Один запуск yt-dlp. `url` або `file`; шляхів у `args` немає — теку додає нативний бік (`-P <dir>`). */
export interface YtDlpJob {
  source: { url: string } | { file: string };
  /** `Inbox/.cache/staging/<…>`: інші теки нативний бік відхиляє. */
  dir: string;
  args: string[];
  /** 0–100; `-1` — запущено, відсоток ще невідомий. */
  onProgress?: (percent: number) => void;
}

export type YtDlpErrorCode = "ytdlp" | "canceled" | "timeout" | "missing" | "init" | "invalid";

/** Помилка нативного боку; `ytdlp` — текст stderr, решта — причина, чому yt-dlp не допрацював. */
export class YtDlpError extends Error {
  constructor(
    readonly code: YtDlpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "YtDlpError";
  }
}

/** Хто запускає yt-dlp: плагін `lifeos-ytdlp` (Rust на ПК, Kotlin на Android) або mock. */
export interface YtDlpHost {
  readonly available: boolean;
  isMetered(): Promise<boolean>;
  /** Кидає `YtDlpError`. */
  run(job: YtDlpJob): Promise<{ out: string }>;
}

export const VIDEO_HEIGHTS = [480, 720, 1080] as const;
export type VideoHeight = (typeof VIDEO_HEIGHTS)[number];
/** Збережене відео мале й грає всюди: ≤720p, H.264/AAC у MP4. */
export const DEFAULT_VIDEO_HEIGHT: VideoHeight = 720;
export const MAX_FILE_SIZE = "500M";
/** Мови субтитрів, разом з автоматичними мовою оригіналу. */
const SUB_LANGS = "uk.*,en.*,ru.*,-live_chat";

/** Тексти пишуться в `errors.fetch`, UI порівнює з ними. */
export const DOWNLOAD_TIMEOUT = "The download stopped responding and was cancelled";
export const VIDEO_TOO_LARGE = "The video is larger than 500 MB";

/**
 * Чи завантажувати посилання через yt-dlp. Instagram — ні: його пости й ріли читаються зі сторінки,
 * як і до появи yt-dlp, поки немає `ig-session` (docs/port/DECISIONS.md).
 */
export function usesYtDlp(url: URL): boolean {
  return prefersYtDlp(url) && detectSource(url).platform !== "instagram";
}

/** Аргументи кроку `fetch`. Імена файлів відносні: `media.*`, `thumb.*`, `subs.<мова>.vtt`. */
export function fetchArgs(opts: { withVideo: boolean; maxHeight?: number }): string[] {
  return [
    "--no-playlist",
    "--no-mtime",
    "--newline",
    "--no-colors",
    "--ignore-config",
    // A failed subtitle (YouTube often answers 429) must not stop the video and description.
    "--ignore-errors",
    ...["--socket-timeout", "30"],
    ...["--retries", "3"],
    ...["-o", "media.%(ext)s"],
    ...["-o", "thumbnail:thumb.%(ext)s"],
    ...["-o", "subtitle:subs.%(ext)s"],
    "--write-info-json",
    "--write-thumbnail",
    ...["--convert-thumbnails", "jpg"],
    "--write-subs",
    "--write-auto-subs",
    ...["--sub-langs", SUB_LANGS],
    ...["--sub-format", "vtt/srt/best"],
    ...["--convert-subs", "vtt"],
    ...(opts.withVideo
      ? [
          ...["-f", "bv*+ba/b"],
          ...[
            "-S",
            `res:${opts.maxHeight ?? DEFAULT_VIDEO_HEIGHT},vcodec:h264,acodec:aac,ext:mp4:m4a`,
          ],
          ...["--merge-output-format", "mp4"],
          ...["--max-filesize", MAX_FILE_SIZE],
        ]
      : ["--skip-download"]),
  ];
}

/** Мале аудіо для розпізнавання: моно MP3 32 кбіт/с (~14 МБ на годину). */
export function audioArgs(): string[] {
  return [
    "--no-playlist",
    "--newline",
    "--no-colors",
    "--ignore-config",
    ...["-o", "audio.%(ext)s"],
    ...["-f", "ba/b"],
    ...["-S", "+size,+br"],
    "-x",
    ...["--audio-format", "mp3"],
    ...["--postprocessor-args", "ExtractAudio:-ac 1 -ar 16000 -b:a 32k"],
  ];
}

type Info = Record<string, unknown>;

const INFO_KEYS = new Set(
  (
    "id title fulltitle description uploader uploader_id uploader_url channel channel_id channel_url " +
    "creator timestamp upload_date duration webpage_url original_url extractor extractor_key tags " +
    "categories view_count like_count comment_count repost_count language chapters width height ext " +
    "track artist album location"
  ).split(" "),
);

/** `info.json` без списку форматів, підписаних адрес CDN та іншого баласту. */
export function trimInfo(info: Info): Info {
  return Object.fromEntries(
    Object.entries(info).filter(([k, v]) => INFO_KEYS.has(k) && v !== null && v !== undefined),
  );
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

const authorOf = (i: Info) => str(i.uploader) ?? str(i.channel) ?? str(i.creator);
const titleOf = (i: Info) => str(i.title) ?? str(i.fulltitle);

function publishedAt(info: Info): string | undefined {
  const ts = num(info.timestamp);
  const day = str(info.upload_date);
  const date =
    ts !== undefined
      ? new Date(Math.round(ts * 1000))
      : day && /^\d{8}$/.test(day)
        ? new Date(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T00:00:00Z`)
        : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

/** `content.md`: назва, автор, повний опис і розділи. */
export function infoToMarkdown(info: Info): string {
  const out: string[] = [];
  const title = titleOf(info);
  if (title) out.push(`# ${title}\n`);
  const meta = [authorOf(info), str(info.extractor_key)].filter(Boolean).join(" · ");
  if (meta) out.push(`${meta}\n`);
  const description = str(info.description);
  if (description) out.push(description);
  if (Array.isArray(info.chapters) && info.chapters.length > 0) {
    out.push("\n## Chapters");
    for (const c of info.chapters) {
      if (typeof c !== "object" || c === null) continue;
      const { start_time, title: name } = c as Info;
      const start = Math.trunc(num(start_time) ?? 0);
      const sec = String(start % 60).padStart(2, "0");
      out.push(`- ${Math.floor(start / 60)}:${sec} ${str(name) ?? ""}`.trimEnd());
    }
  }
  return out.join("\n").trim();
}

/** `subs.uk-orig.vtt` → `uk-orig`. */
const subLang = (path: string) => basename(path).split(".").at(-2) ?? "";

/** Субтитри мовою відео, якщо вона відома, інакше перші; `*-orig` краще за автопереклад. */
export function bestSubtitles(subs: readonly string[], language?: string): string | undefined {
  const own = language ? subs.filter((s) => subLang(s).startsWith(language)) : [];
  const pool = own.length > 0 ? own : subs;
  return pool.find((s) => subLang(s).endsWith("-orig")) ?? pool[0];
}

const VIDEO_FILE = /^media\.(mp4|webm|mkv|mov|m4v)$/i;
const AUDIO_FILE = /^media\.(mp3|m4a|opus|ogg|aac|flac|wav)$/i;
const THUMB_FILE = /^thumb\.(jpe?g|png|webp)$/i;
const SUBS_FILE = /^subs\..+\.vtt$/i;

/**
 * Збирає те, що yt-dlp записав у `dir` за `fetchArgs`. Беруться лише готові файли: `media.f137.mp4`
 * (доріжка без звуку від невдалого злиття), `*.part` і `*.ytdl` ігноруються.
 */
export async function collectFetch(fs: VaultFs, dir: string): Promise<VideoFetch> {
  const names = (await fs.list(dir))
    .filter((e) => !e.isDir)
    .map((e) => e.name)
    .sort();
  const infoName = names.find((n) => n.endsWith(".info.json"));
  let info: Info | null = null;
  if (infoName) {
    try {
      const json: unknown = JSON.parse(await fs.readText(join(dir, infoName)));
      if (typeof json === "object" && json !== null && !Array.isArray(json))
        info = trimInfo(json as Info);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  }
  if (!info) throw new DownloadFailed("yt-dlp wrote no metadata");

  const durationSec = num(info.duration);
  const language = str(info.language);
  const files: FetchedFile[] = [];
  const add = (name: string, file: Omit<FetchedFile, "path">) =>
    files.push({ path: join(dir, name), ...file });
  const timed = durationSec !== undefined ? { durationSec } : {};

  const video = names.find((n) => VIDEO_FILE.test(n));
  const audio = video ? undefined : names.find((n) => AUDIO_FILE.test(n));
  if (video) add(video, { name: `video${extension(video)}`, role: "video", ...timed });
  if (audio) add(audio, { name: `audio${extension(audio)}`, role: "audio", ...timed });
  const thumb = names.find((n) => THUMB_FILE.test(n));
  if (thumb) add(thumb, { name: `thumb${extension(thumb)}`, role: "thumbnail" });
  const subs = bestSubtitles(
    names.filter((n) => SUBS_FILE.test(n)),
    language,
  );
  if (subs) add(subs, { name: subs, role: "subtitles", mime: "text/vtt" });

  const source: VideoFetch["source"] = {};
  const title = titleOf(info);
  const author = authorOf(info);
  const published = publishedAt(info);
  if (title) source.title = title;
  if (author) source.author = author;
  if (published) source.publishedAt = published;
  if (durationSec !== undefined) source.durationSec = durationSec;
  if (language) source.language = language;
  return {
    files,
    content: infoToMarkdown(info),
    info,
    source,
    hasVideo: video !== undefined,
    ...(audio ? { kind: "audio" as const } : {}),
  };
}

/** Текст помилки yt-dlp → типізована помилка (як `YtDlp.classify` у Flutter). */
export function classifyYtDlpError(
  message: string,
  now: Date = new Date(),
): DownloadFailed | NetworkError | QuotaExceeded {
  const m = message.toLowerCase();
  const last = (
    message
      .split("\n")
      .filter((l) => l.trim() !== "")
      .at(-1) ?? message
  )
    .replace(/^ERROR:\s*/, "")
    .trim();
  const has = (...parts: string[]) => parts.some((p) => m.includes(p));
  if (
    has(
      "there is no video",
      "no video could be found",
      "no video formats found",
      "unsupported url",
    ) ||
    // A channel tab or page that is not a video (`[youtube:tab]`).
    /does not have an? .* tab/.test(m)
  )
    return new DownloadFailed(last, true);
  if (
    (has("unable to download webpage") && has("errno", "timed out")) ||
    has("temporary failure in name resolution", "network is unreachable", "connection reset")
  )
    return new NetworkError(last);
  if (has("http error 429", "rate-limit"))
    return new QuotaExceeded(last, new Date(now.getTime() + 30 * 60_000));
  return new DownloadFailed(last);
}

/** yt-dlp для кроків `fetch` (відео, опис, субтитри) і `transcribe` (аудіо). */
export class YtDlpDownloader implements VideoDownloader, VideoSource {
  constructor(private readonly opts: { host: YtDlpHost; fs: VaultFs; maxHeight?: number }) {}

  get available(): boolean {
    return this.opts.host.available;
  }

  isMetered(): Promise<boolean> {
    return this.opts.host.isMetered();
  }

  async fetch(
    url: string,
    dir: string,
    o: { withVideo: boolean; onProgress?: (percent: number) => void },
  ): Promise<VideoFetch> {
    const { fs, maxHeight } = this.opts;
    const args = fetchArgs({
      withVideo: o.withVideo,
      ...(maxHeight !== undefined ? { maxHeight } : {}),
    });
    let out = "";
    try {
      out = await this.run({ source: { url }, dir, args }, o.onProgress);
    } catch (e) {
      // Partial success (e.g. only subtitles failed): keep what came.
      if (!(e instanceof DownloadFailed) || e.noVideo) throw e;
      const got = await collectFetch(fs, dir).catch(() => null);
      if (!got || (o.withVideo && !got.hasVideo && got.kind !== "audio")) throw e;
      return got;
    }
    const got = await collectFetch(fs, dir);
    if (o.withVideo && !got.hasVideo && out.includes("larger than max-filesize"))
      return { ...got, warning: VIDEO_TOO_LARGE };
    return got;
  }

  async audioForTranscript(
    source: string,
    dir: string,
    onProgress?: (percent: number) => void,
  ): Promise<AudioFile> {
    const { fs } = this.opts;
    await this.run(
      {
        source: /^https?:\/\//i.test(source) ? { url: source } : { file: source },
        dir,
        args: audioArgs(),
      },
      onProgress,
    );
    const path = join(dir, "audio.mp3");
    if (!(await fs.exists(path))) throw new DownloadFailed("No audio track");
    return { name: "audio.mp3", bytes: await fs.readBytes(path) };
  }

  private async run(job: YtDlpJob, onProgress?: (percent: number) => void): Promise<string> {
    try {
      onProgress?.(-1);
      return (await this.opts.host.run(onProgress ? { ...job, onProgress } : job)).out;
    } catch (e) {
      if (!(e instanceof YtDlpError)) throw e;
      if (e.code === "canceled") throw new StepCancelled();
      if (e.code === "ytdlp") throw classifyYtDlpError(e.message);
      throw new DownloadFailed(e.code === "timeout" ? DOWNLOAD_TIMEOUT : e.message);
    }
  }
}
