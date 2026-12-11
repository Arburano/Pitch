import { basename, extension, join } from "./fs";

export type Json = Record<string, unknown>;

export type StepState =
  | "pending"
  | "running"
  | "done"
  | "failed"
  | "skipped"
  | "needs_review"
  | "waiting_quota"
  | "waiting_pc";

export const PIPELINE_STEPS = [
  "fetch",
  "transcribe",
  "ocr",
  "enrich",
  "classify",
  "chunk",
  "embed",
] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

const obj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Один запис: типізований погляд на `item.json` (schemas/item.schema.json).
 * Сирий JSON зберігається як є, щоб невідомі цій версії поля пережили цикл читання-запису.
 */
export class Item {
  constructor(
    readonly json: Json,
    /** Абсолютний шлях теки запису (`items/YYYY/MM/<id>/`). */
    readonly dirPath: string,
  ) {}

  get id(): string {
    return this.json.id as string;
  }
  get createdAt(): Date {
    return new Date(this.json.createdAt as string);
  }
  get kind(): string {
    return this.json.kind as string;
  }
  private get source(): Json {
    return obj(this.json.source);
  }
  get url(): string | undefined {
    return str(this.source.url);
  }
  get canonicalUrl(): string | undefined {
    return str(this.source.canonicalUrl) ?? this.url;
  }
  get platform(): string | undefined {
    return str(this.source.platform);
  }
  /** Назва сторінки чи відео з кроку `fetch`. */
  get sourceTitle(): string | undefined {
    return str(this.source.title);
  }
  get author(): string | undefined {
    return str(this.source.author);
  }
  get durationSec(): number | undefined {
    return typeof this.source.durationSec === "number" ? this.source.durationSec : undefined;
  }
  get userNote(): string | undefined {
    return str(this.json.userNote);
  }
  private get ai(): Json {
    return obj(this.json.ai);
  }
  get aiTitle(): string | undefined {
    return str(this.ai.title);
  }
  get aiSummary(): string | undefined {
    return str(this.ai.summary);
  }
  get outline(): { heading: string; points: string[] }[] {
    return arr(this.ai.outline).flatMap((o) => {
      const heading = str(obj(o).heading);
      if (heading === undefined) return [];
      return [
        { heading, points: arr(obj(o).points).filter((p): p is string => typeof p === "string") },
      ];
    });
  }
  get keyPoints(): string[] {
    return arr(this.ai.keyPoints).filter((p): p is string => typeof p === "string");
  }
  get tags(): string[] {
    return arr(this.ai.tags).filter((p): p is string => typeof p === "string");
  }
  get pinned(): boolean {
    return this.json.pinned === true;
  }
  /** Збережено з «Не завантажувати»: лише прев'ю й опис, без файлу відео. */
  get skipVideo(): boolean {
    return this.json.skipVideo === true;
  }
  get deleted(): boolean {
    return this.json.deletedAt != null;
  }
  get projectIds(): string[] {
    return arr(this.json.projects).map((p) => obj(p).id as string);
  }
  get media(): MediaFile[] {
    return arr(this.json.media).map((m) => new MediaFile(obj(m), this.dirPath));
  }
  get status(): Partial<Record<PipelineStep, StepState>> {
    return obj(this.json.status) as Partial<Record<PipelineStep, StepState>>;
  }
  /** Остання помилка кожного кроку конвеєра. */
  get errors(): Record<string, string> {
    return obj(this.json.errors) as Record<string, string>;
  }
}

export const TEXT_EXTENSIONS = new Set([
  ".md",
  ".markdown",
  ".txt",
  ".csv",
  ".json",
  ".html",
  ".htm",
  ".xml",
  ".yaml",
  ".yml",
  ".log",
]);

/** Файл у теці `media/` запису. */
export class MediaFile {
  readonly file: string;
  readonly sha256: string;
  readonly mime: string | undefined;
  readonly bytes: number | undefined;
  /** `video`, `audio`, `thumbnail`, `subtitles`, `image` — для файлів з `fetch`; немає для файлів користувача. */
  readonly role: string | undefined;
  readonly absolutePath: string;

  constructor(j: Json, dirPath: string) {
    this.file = j.file as string;
    this.sha256 = j.sha256 as string;
    this.mime = str(j.mime);
    this.bytes = typeof j.bytes === "number" ? j.bytes : undefined;
    this.role = str(j.role);
    this.absolutePath = join(dirPath, this.file);
  }

  get fetched(): boolean {
    return this.role !== undefined;
  }
  get name(): string {
    return basename(this.file);
  }
  get extension(): string {
    return extension(this.file);
  }
  get isSubtitles(): boolean {
    return this.role === "subtitles" || this.extension === ".vtt";
  }
  get isText(): boolean {
    return TEXT_EXTENSIONS.has(this.extension);
  }
  get isImage(): boolean {
    return (this.mime ?? "").startsWith("image/");
  }
  get isVideo(): boolean {
    return (this.mime ?? "").startsWith("video/");
  }
  get isAudio(): boolean {
    return (this.mime ?? "").startsWith("audio/");
  }
  get isPdf(): boolean {
    return this.extension === ".pdf" || this.mime === "application/pdf";
  }
}

/** Запис разом із текстами — для стрічки, пошуку й AI. */
export class ItemEntry {
  constructor(
    readonly item: Item,
    /** `raw.txt` або перший текстовий файл медіа. */
    readonly text: string,
    /** Текст сторінки або опис відео з `fetch` (`content.md`). */
    readonly fetched = "",
    /** Чистий текст `transcript.vtt`. */
    readonly transcript = "",
  ) {}

  get fullText(): string {
    return [this.text, this.fetched, this.transcript].filter((s) => s.trim() !== "").join("\n\n");
  }

  /** Назва для показу: від AI, інакше виведена зі вмісту. */
  get title(): string | undefined {
    const ai = this.item.aiTitle?.trim();
    if (ai) return ai;
    const fetchedTitle = this.item.sourceTitle?.trim();
    if (fetchedTitle) return fetchedTitle;
    const url = this.item.url;
    const trimmed = this.text.trim();
    if (url !== undefined && (trimmed === "" || trimmed === url) && URL.canParse(url)) {
      return titleFromUrl(new URL(url));
    }
    const media = this.item.media;
    const first = media[0];
    if (first && trimmed === "") {
      return media.length === 1 ? first.name : `${first.name} +${media.length - 1}`;
    }
    if (first?.isText) return first.name;
    return undefined;
  }

  /** Прев'ю без дубля URL; для голого посилання — опис з `fetch`. */
  get preview(): string {
    const t = this.text.trim();
    if (this.item.url !== undefined && t === this.item.url) {
      // content.md починається з «# назва»; назва показується окремо.
      return this.fetched
        .split("\n")
        .filter((l) => l.trim() !== "" && !l.startsWith("# "))
        .slice(0, 6)
        .join("\n")
        .trim();
    }
    return t;
  }
}

function titleFromUrl(u: URL): string {
  const host = u.hostname.replace(/^www\./, "");
  const segments = u.pathname.split("/").filter((s) => s !== "");
  const lastSegment = segments[segments.length - 1];
  if (lastSegment === undefined) return host;
  const last = decodeURIComponent(lastSegment)
    .replace(/[-_]+/g, " ")
    .replace(/\.\w{2,5}$/, "");
  return last.length < 3 ? `${host}/${segments.join("/")}` : `${host} — ${last}`;
}
