import { BadResponse, type Llm } from "@study/providers";
import type { Item, ItemEntry, Vault } from "@study/vault";
import type { StepPlan, StepRunner } from "./stepQueue";

/** Чи досить у записі вмісту для кроку `enrich`. */
export type EnrichReadiness =
  | "ready"
  | "waiting_for_download"
  | "waiting_for_transcript"
  /** Лише посилання чи медіа без тексту, і більше нічого не надійде. */
  | "needs_content"
  /** Відео без мовлення (музика, звуки) і майже без опису: не варте саммарі. */
  | "no_speech";

export const ENRICH_MIN_CHARS = 40;
/** Текст для моделі обрізається, щоб вкластися в безкоштовні ліміти токенів. */
export const ENRICH_MAX_CHARS = 24_000;
/** Беззвучне відео потребує стількох слів власного опису. */
export const MIN_VIDEO_WORDS = 25;
/** Вміст, довший за це, отримує план розділів. */
export const OUTLINE_FROM = 1500;

export const CONTENT_TYPES = [
  "idea",
  "tutorial",
  "news",
  "reference",
  "prompt",
  "tool",
  "thought",
  "discussion",
];

const BUSY = new Set(["pending", "running", "waiting_quota"]);

const isVideo = (item: Item) =>
  item.kind === "video" || item.durationSec !== undefined || item.media.some((m) => m.isVideo);

/** Слова тексту без посилань, хештегів і згадок. */
function meaningful(text: string): number {
  return (text.replace(/https?:\/\/\S+/g, " ").match(/(?<![#@\w])\p{L}[\p{L}\p{N}']+/gu) ?? [])
    .length;
}

/** `content.md` без рядка назви й рядка «сайт · автор». */
export function fetchedBody(markdown: string): string {
  return markdown
    .split("\n")
    .filter((l) => !l.startsWith("# "))
    .join("\n")
    .trim();
}

export function enrichReadiness(entry: ItemEntry): EnrichReadiness {
  const item = entry.item;
  const url = item.url;
  const status = item.status as Record<string, string | undefined>;
  if (url !== undefined && BUSY.has(status.fetch ?? "pending")) return "waiting_for_download";
  if (BUSY.has(status.transcribe ?? "skipped")) return "waiting_for_transcript";
  let text = entry.text;
  if (url !== undefined) text = text.replaceAll(url, "");
  const own =
    text.trim().length +
    (item.userNote?.trim().length ?? 0) +
    entry.fetched.trim().length +
    entry.transcript.trim().length;
  if (isVideo(item) && entry.transcript.trim() === "") {
    if (
      meaningful(`${text}\n${item.userNote ?? ""}\n${fetchedBody(entry.fetched)}`) < MIN_VIDEO_WORDS
    )
      return "no_speech";
  }
  return own >= ENRICH_MIN_CHARS ? "ready" : "needs_content";
}

export const ENRICH_SYSTEM = `You index a personal archive of saved content: AI chat answers, articles,
social posts, notes and files. Describe the item so it can be found later.
- Write title, summary, keyPoints and tags in the language of the content
  (Ukrainian stays Ukrainian, English stays English).
- title: specific, at most 90 characters, no quotes, no trailing period.
- summary: 2-4 sentences on what it is and why it may matter.
- keyPoints: up to 5 short facts, ideas or steps; empty for short items.
- outline: only when asked for it (long videos, talks, articles): 2-6
  sections in the order of the content, each with a short heading and
  1-4 points that say what is actually explained there. Otherwise empty.
- tags: 3-7 lowercase topic words or short phrases, no '#'.
- contentType: one of idea, tutorial, news, reference, prompt, tool,
  thought, discussion.
- language: ISO 639-1 code of the content.
Transcripts are machine speech-to-text: fix obvious recognition errors
silently and ignore filler words.
The user's note, if present, explains why they saved it; use it as context
but describe the content itself. Never invent facts that are not in it.`;

export const ENRICH_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    summary: { type: "STRING" },
    keyPoints: { type: "ARRAY", items: { type: "STRING" } },
    tags: { type: "ARRAY", items: { type: "STRING" } },
    contentType: { type: "STRING", enum: CONTENT_TYPES },
    language: { type: "STRING" },
    outline: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          heading: { type: "STRING" },
          points: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["heading", "points"],
      },
    },
  },
  required: ["title", "summary", "tags", "contentType", "language"],
  propertyOrdering: ["title", "summary", "keyPoints", "tags", "contentType", "language", "outline"],
};

export function enrichPrompt(entry: ItemEntry): string {
  const item = entry.item;
  const lines = [`Kind: ${item.kind}`];
  if (item.url) lines.push(`URL: ${item.url}`);
  if (item.author) lines.push(`Author: ${item.author}`);
  const files = item.media.filter((m) => !m.fetched).map((m) => m.name);
  if (files.length > 0) lines.push(`Files: ${files.join(", ")}`);
  if (item.userNote) lines.push(`User note: ${item.userNote}`);
  let budget = ENRICH_MAX_CHARS;
  const section = (label: string, text: string) => {
    let t = text.trim();
    if (t === "" || budget <= 0) return;
    if (t.length > budget) t = `${t.slice(0, budget)}\n[…truncated]`;
    budget -= t.length;
    lines.push(`${label}:`, '"""', t, '"""');
  };
  section("Content", item.url !== undefined && entry.text.trim() === item.url ? "" : entry.text);
  section("Downloaded page or video description", entry.fetched);
  section("Transcript of the video or audio", entry.transcript);
  const long = entry.transcript.length + fetchedBody(entry.fetched).length > OUTLINE_FROM;
  lines.push(long ? "This is long: also give an outline." : "Short item: leave outline empty.");
  return `${lines.join("\n")}\n`;
}

/** Перевіряє вивід моделі за частиною `ai` схеми item.json. */
export function cleanEnrich(out: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown, max: number): string | undefined => {
    if (typeof v !== "string") return undefined;
    const t = v.trim().replace(/\s+/g, " ");
    if (t === "") return undefined;
    return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
  };
  const list = (v: unknown, maxItems: number, maxLen: number) =>
    (Array.isArray(v) ? v : [])
      .map((e) => str(e, maxLen))
      .filter((e): e is string => e !== undefined)
      .slice(0, maxItems);
  const title = str(out.title, 120);
  const summary = str(out.summary, 1200);
  if (!title || !summary) throw new BadResponse("Model returned no title or summary");
  const tags = [
    ...new Set(list(out.tags, 10, 40).map((t) => t.toLowerCase().replace(/^#/, ""))),
  ].filter(Boolean);
  const lang = str(out.language, 8)?.toLowerCase();
  const outline = (Array.isArray(out.outline) ? out.outline : [])
    .flatMap((o) => {
      if (!o || typeof o !== "object") return [];
      const heading = str((o as Record<string, unknown>).heading, 120);
      return heading
        ? [{ heading, points: list((o as Record<string, unknown>).points, 4, 300) }]
        : [];
    })
    .slice(0, 6);
  return {
    title,
    summary,
    keyPoints: list(out.keyPoints, 5, 300),
    tags,
    ...(typeof out.contentType === "string" && CONTENT_TYPES.includes(out.contentType)
      ? { contentType: out.contentType }
      : {}),
    ...(lang && /^[a-z]{2,3}$/.test(lang) ? { language: lang } : {}),
    outline,
  };
}

/** Шар `ai` без повторного запуску: модель + чистка, поля, яких крок не дає, зберігаються. */
export async function runEnrich(llm: Llm, entry: ItemEntry): Promise<Record<string, unknown>> {
  const out = await llm.generateJson({
    system: ENRICH_SYSTEM,
    prompt: enrichPrompt(entry),
    schema: ENRICH_SCHEMA,
  });
  return {
    ...((entry.item.json.ai as Record<string, unknown> | undefined) ?? {}),
    ...cleanEnrich(out),
  };
}

/** Повідомлення в `errors.enrich` беззвучних відео без опису; кнопка «Підсумувати» все одно запускає. */
export const NO_SPEECH = "No speech or text to summarize";

/** `enrich` для `StepQueue`: чекає завантаження й транскрипції, пропускає приватні теми. */
export class EnrichRunner implements StepRunner {
  readonly step = "enrich";
  readonly skipsPrivate = true;

  constructor(
    private readonly vault: Vault,
    private readonly llm: Llm,
  ) {}

  plan(entry: ItemEntry): StepPlan {
    const r = enrichReadiness(entry);
    if (r === "ready") return { kind: "run" };
    if (r === "no_speech") return { kind: "skip", reason: NO_SPEECH };
    return { kind: "wait" };
  }

  async run(entry: ItemEntry): Promise<void> {
    const ai = await runEnrich(this.llm, entry);
    await this.vault.setStep(entry.item.id, "enrich", "done", { changes: { ai } });
  }
}
