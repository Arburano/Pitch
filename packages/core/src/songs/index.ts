import { type Cue, parseSubtitles, parseTimestamp } from "../subtitles/parse";
import { tokenize } from "../subtitles/tokenize";
import type { WordStatus } from "../words";

/** Останній рядок пісні не має «наступного» — показуємо його стільки. */
const LAST_LINE_MS = 6000;
const STAMP = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g;
const TAG = /^\[([a-z]+):(.*)\]$/i;

export interface Lyrics {
  lines: Cue[];
  /** Чи є в рядків час (інакше start = end = 0). */
  timed: boolean;
  title?: string;
  artist?: string;
}

/** `[01:02.34]текст`, кілька міток на рядок, `[offset:±мс]`, мітки слів `<01:02.3>`. */
function parseLrc(text: string): Lyrics | null {
  const tags = new Map<string, string>();
  const raw: { start: number; text: string }[] = [];
  for (const line of text.replace(/^\ufeff/, "").split(/\r?\n/)) {
    const tag = TAG.exec(line.trim());
    if (tag?.[1] && !/^\d/.test(tag[1])) {
      tags.set(tag[1].toLowerCase(), (tag[2] ?? "").trim());
      continue;
    }
    const stamps = [...line.matchAll(STAMP)].map((m) => {
      const value = (m[1] ?? "").replace(/^(\d+:\d{2}):/, "$1.");
      return parseTimestamp(value.includes(".") ? value : `${value}.0`);
    });
    if (stamps.length === 0) continue;
    const words = line
      .replace(STAMP, "")
      .replace(/<[\d:.]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    for (const start of stamps) if (start !== null) raw.push({ start, text: words });
  }
  if (raw.length === 0) return null;
  // Додатне зміщення в LRC показує текст раніше.
  const offset = Number(tags.get("offset")) || 0;
  raw.sort((a, b) => a.start - b.start);
  const lines = raw
    .map((line, i) => ({
      start: Math.max(0, line.start - offset),
      end: Math.max(0, (raw[i + 1]?.start ?? line.start + LAST_LINE_MS) - offset),
      text: line.text,
    }))
    // Порожній рядок у LRC — програш: він лише закінчує попередній.
    .filter((l) => l.text !== "" && l.end > l.start)
    .map((l, index) => ({ ...l, index }));
  return { lines, timed: true, title: tags.get("ti"), artist: tags.get("ar") };
}

/** Текст пісні в будь-якому вигляді: LRC, SRT / VTT або просто рядки. */
export function parseLyrics(text: string): Lyrics {
  const lrc = parseLrc(text);
  if (lrc && lrc.lines.length > 0) return lrc;
  if (text.includes("-->")) {
    const lines = parseSubtitles(text, "lyrics.srt");
    if (lines.length > 0) return { lines, timed: true };
  }
  return {
    timed: false,
    lines: text
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      // «[Chorus]», «[Verse 1: …]» — розмітка сайтів із текстами, а не слова пісні
      .filter((l) => l !== "" && !/^\[.*\]$/.test(l))
      .map((l, index) => ({ index, start: 0, end: 0, text: l })),
  };
}

/** «03. Artist - Title (Official Video).mp3» → виконавець і назва. */
export function songFromFileName(name: string): { artist: string; title: string } {
  const base = name
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/_/g, " ")
    .replace(/[([][^)\]]*(official|lyric|audio|video|remaster|hd|hq)[^)\]]*[)\]]/gi, "")
    .replace(/^\s*\d{1,3}\s*[.)-]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
  const [first = "", ...rest] = base.split(/\s+[-–—]\s+/);
  return rest.length > 0
    ? { artist: first.trim(), title: rest.join(" - ").trim() }
    : { artist: "", title: first.trim() };
}

export interface GapTask {
  /** Номер рядка в пісні. */
  line: number;
  before: string;
  answer: string;
  after: string;
}

/**
 * Рядки для вправи «впиши, що почув»: у кожному сховане одне слово. Перевага — словам, які
 * людина вчить або ще не знає; повторів того самого рядка (приспіву) немає.
 */
export function gapTasks(
  lines: readonly Pick<Cue, "text">[],
  statusOf: (norm: string) => WordStatus | undefined,
  limit = 10,
): GapTask[] {
  const seen = new Set<string>();
  const tasks: (GapTask & { weight: number })[] = [];
  lines.forEach(({ text }, line) => {
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const tokens = tokenize(text);
    if (tokens.filter((t) => t.kind === "word").length < 3) return;
    let best: { at: number; weight: number } | null = null;
    tokens.forEach((t, at) => {
      if (t.kind !== "word" || t.text.length < 3) return;
      const status = statusOf(t.norm);
      const weight =
        (status === "learning" ? 40 : status === "new" ? 30 : status === "known" ? 10 : 0) +
        Math.min(9, t.text.length);
      if (!best || weight > best.weight) best = { at, weight };
    });
    const pick = best as { at: number; weight: number } | null;
    if (!pick) return;
    const join = (from: number, to?: number) =>
      tokens
        .slice(from, to)
        .map((t) => t.text)
        .join("");
    tasks.push({
      line,
      before: join(0, pick.at),
      answer: tokens[pick.at]?.text ?? "",
      after: join(pick.at + 1),
      weight: pick.weight,
    });
  });
  return tasks
    .sort((a, b) => b.weight - a.weight || a.line - b.line)
    .slice(0, limit)
    .sort((a, b) => a.line - b.line)
    .map(({ weight: _, ...task }) => task);
}

export interface Expression {
  /** Як у рядку пісні. */
  text: string;
  meaning: string;
  note: string;
}
export interface LineNotes {
  translation: string;
  expressions: Expression[];
}

/** Розбір пісні від ШІ — недовірений JSON: зайве відкидається, рядків рівно стільки, скільки в пісні. */
export function parseSongNotes(json: unknown, texts: readonly string[]): LineNotes[] | null {
  const lines = (json as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines) || lines.length !== texts.length) return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return lines.map((raw, i) => {
    const line = (raw ?? {}) as { translation?: unknown; expressions?: unknown };
    const text = (texts[i] ?? "").toLowerCase();
    const expressions = (Array.isArray(line.expressions) ? line.expressions : [])
      .map((e: Record<string, unknown> | null) => ({
        text: str(e?.text),
        meaning: str(e?.meaning),
        note: str(e?.note),
      }))
      // Вислів, якого в рядку немає, — вигадка моделі.
      .filter((e) => e.text && e.meaning && text.includes(e.text.toLowerCase()));
    return { translation: str(line.translation), expressions };
  });
}
