/** WebVTT: `transcript.vtt` і субтитри, збережені кроком `fetch`. Час — у мілісекундах. */

export interface Cue {
  startMs: number;
  endMs: number;
  text: string;
}

const TIMING = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})/;

function parseTime(s: string): number {
  const parts = s.replace(",", ".").split(":");
  const sec = Number(parts[parts.length - 1]);
  const min = Number(parts[parts.length - 2]);
  const hours = parts.length > 2 ? Number(parts[0]) : 0;
  return Math.round((hours * 3600 + min * 60) * 1000 + sec * 1000);
}

/** Репліки WebVTT (або SRT) без інлайн-тегів; повтори автосубтитрів згорнуто. */
export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
  const lines = vtt.replace(/\r\n/g, "\n").split("\n");
  let lastLine: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const m = TIMING.exec(lines[i] ?? "");
    if (!m) continue;
    const startMs = parseTime(m[1] ?? "");
    const endMs = parseTime(m[2] ?? "");
    const text: string[] = [];
    for (i++; i < lines.length && (lines[i] ?? "").trim() !== ""; i++) {
      const clean = (lines[i] ?? "")
        .replace(/<[^>]+>/g, "")
        .replaceAll("&amp;", "&")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&nbsp;", " ")
        .trim();
      // Автосубтитри повторюють попередній рядок перед новим.
      if (clean === "" || clean === lastLine) continue;
      text.push(clean);
      lastLine = clean;
    }
    if (text.length > 0) cues.push({ startMs, endMs, text: text.join(" ") });
  }
  return cues;
}

/** Транскрипт абзацами (розрив після пауз > 2 с). */
export function vttToText(vtt: string): string {
  let out = "";
  let prev: Cue | undefined;
  for (const c of parseVtt(vtt)) {
    if (prev) out += c.startMs - prev.endMs > 2000 ? "\n\n" : " ";
    out += c.text;
    prev = c;
  }
  return out.trim();
}

function stamp(ms: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${two(h)}:${two(m)}:${two(s)}.${String(ms % 1000).padStart(3, "0")}`;
}

export function toVtt(cues: Iterable<Cue>): string {
  let out = "WEBVTT\n\n";
  for (const c of cues) out += `${stamp(c.startMs)} --> ${stamp(c.endMs)}\n${c.text.trim()}\n\n`;
  return out;
}

/** Фрази, які speech-to-text вигадує на музиці, шумі чи тиші. */
const HALLUCINATIONS = new Set([
  "you",
  "thank you",
  "thanks",
  "thank you for watching",
  "thanks for watching",
  "ah",
  "oh",
  "uh",
  "um",
  "hmm",
  "mm",
  "music",
  "applause",
  "laughter",
  "bye",
  "so",
  "okay",
  "дякую",
  "дякую за перегляд",
  "дякуємо за перегляд",
  "спасибо",
  "спасибо за просмотр",
  "продолжение следует",
  "музыка",
  "музика",
  "субтитры сделал dimatorzok",
  "редактор субтитров а.семкин",
  "корректор а.егорова",
]);

const BRACKETED = /[[(（*♪♫][^\])）*♪♫]{0,40}[\])）*♪♫]?/g;
const WORD = /[\p{L}\p{N}']{2,}/gu;

/** Чи транскрипт містить справжнє мовлення: щонайменше 5 слів поза маркерами музики й галюцинаціями. */
export function hasSpeech(text: string): boolean {
  const lines = text
    .replace(BRACKETED, " ")
    .split(/[\n.!?…]+/)
    .map((l) =>
      l
        .toLowerCase()
        .replace(/[^\p{L}\p{N}' ]/gu, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((l) => l !== "" && !HALLUCINATIONS.has(l));
  let words = 0;
  for (const l of lines) words += l.match(WORD)?.length ?? 0;
  return words >= 5;
}
