import { type Block, countWords } from "../books";
import { type Rng, randInt, shuffle } from "../training/random";

export interface ReadingQuestion {
  q: string;
  options: string[];
  /** Номер правильного варіанта. */
  answer: number;
  /** Абзац, у якому є відповідь. */
  paragraph: number;
}

export interface Passage {
  /** Вбудований текст або `книга:розділ:абзац`. */
  id: string;
  title: string;
  paragraphs: string[];
  questions: ReadingQuestion[];
}

/**
 * normal — звичне читання, щоб знати свою швидкість; guide — ведений рядок; groups — групи слів;
 * find — пошук по тексту; rsvp — слово за словом.
 */
export type ReadingModeId = "normal" | "guide" | "groups" | "find" | "rsvp";
export const READING_MODES: readonly ReadingModeId[] = [
  "normal",
  "guide",
  "groups",
  "find",
  "rsvp",
];
/** Швидкість веде додаток, а не читач. */
export const isPaced = (mode: ReadingModeId) => mode !== "normal" && mode !== "find";

/** Нижче цього розуміння швидкість не зараховується. */
export const PASS_SHARE = 0.75;
export const WPM_MIN = 80;
export const WPM_MAX = 900;
const WPM_START = 180;

export interface ReadingResult {
  mode: string;
  wpm: number;
  correct: number;
  total: number;
  sourceId: string | null;
  at: number;
}

export const isPassed = (r: Pick<ReadingResult, "correct" | "total">) =>
  r.total > 0 && r.correct / r.total >= PASS_SHARE;

/**
 * Спроби, які рахуються: лише перше знайомство з текстом. Удруге відповіді вже відомі, хоч
 * якою була швидкість.
 */
export function countedReadings<T extends ReadingResult>(attempts: readonly T[]): T[] {
  const seen = new Set<string>();
  return [...attempts]
    .sort((a, b) => a.at - b.at)
    .filter((a) => {
      if (a.sourceId === null) return true;
      if (seen.has(a.sourceId)) return false;
      seen.add(a.sourceId);
      return true;
    });
}

/** Найвища швидкість із розумінням від 75%. */
export function bestWpm(
  attempts: readonly ReadingResult[],
  mode: ReadingModeId,
): number | undefined {
  const own = countedReadings(attempts).filter((a) => a.mode === mode && isPassed(a));
  return own.length ? Math.round(Math.max(...own.map((a) => a.wpm))) : undefined;
}

/** Звична швидкість: середина останніх п'яти зарахованих звичайних читань. */
export function usualWpm(attempts: readonly ReadingResult[]): number | undefined {
  const own = countedReadings(attempts)
    .filter((a) => a.mode === "normal" && isPassed(a))
    .slice(-5)
    .map((a) => a.wpm)
    .sort((a, b) => a - b);
  return own.length ? Math.round(own[own.length >> 1] as number) : undefined;
}

const clampWpm = (wpm: number) => Math.min(WPM_MAX, Math.max(WPM_MIN, Math.round(wpm / 5) * 5));

/** З якою швидкістю вести наступну вправу: зрозумів — на 10% швидше, ні — на 10% повільніше. */
export function nextWpm(attempts: readonly ReadingResult[], mode: ReadingModeId): number {
  const last = [...attempts]
    .sort((a, b) => a.at - b.at)
    .filter((a) => a.mode === mode)
    .at(-1);
  if (last) return clampWpm(last.wpm * (isPassed(last) ? 1.1 : 0.9));
  return clampWpm(usualWpm(attempts) ?? WPM_START);
}

export const passageWords = (p: Pick<Passage, "paragraphs">) =>
  p.paragraphs.reduce((sum, x) => sum + countWords(x), 0);

/** Текст, якого ще не читали; коли прочитано всі — той, що був найдавніше. */
export function nextPassage<T extends { id: string }>(
  texts: readonly T[],
  attempts: readonly ReadingResult[],
): { passage: T; seen: boolean } | undefined {
  const last = (id: string) =>
    Math.max(0, ...attempts.filter((a) => a.sourceId === id).map((a) => a.at));
  const passage = [...texts].sort((a, b) => last(a.id) - last(b.id))[0];
  return passage && { passage, seen: last(passage.id) > 0 };
}

export interface PacedWord {
  text: string;
  paragraph: number;
  /** Скільки слово на екрані, мс. */
  ms: number;
}

/**
 * Слова з тривалістю: довгі й ті, після яких кома чи крапка, — довше, але весь текст займає
 * рівно стільки, скільки обіцяє швидкість.
 */
export function pacedWords(paragraphs: readonly string[], wpm: number): PacedWord[] {
  const words = paragraphs.flatMap((p, paragraph) =>
    p
      .split(/\s+/)
      .filter(Boolean)
      .map((text) => {
        const pause = /[.!?…]["»”]?$/.test(text) ? 0.9 : /[,;:—–-]$/.test(text) ? 0.4 : 0;
        return { text, paragraph, weight: 0.7 + Math.min(text.length, 14) * 0.06 + pause };
      }),
  );
  const total = words.reduce((s, w) => s + w.weight, 0);
  const budget = (words.length / wpm) * 60_000;
  return words.map(({ text, paragraph, weight }) => ({
    text,
    paragraph,
    ms: (weight / total) * budget,
  }));
}

export interface WordGroup {
  /** Перше слово і наступне за останнім. */
  start: number;
  end: number;
}

/** Групи по 2–4 слова: не довші, ніж око бере за одну зупинку, і не через розділовий знак. */
export function wordGroups(words: readonly PacedWord[], maxChars = 20): WordGroup[] {
  const groups: WordGroup[] = [];
  let start = 0;
  let chars = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as PacedWord;
    const next = words[i + 1];
    chars += w.text.length + 1;
    const stop =
      !next ||
      next.paragraph !== w.paragraph ||
      /[.!?…,;:—–]["»”]?$/.test(w.text) ||
      i - start >= 3 ||
      chars + next.text.length > maxChars;
    if (stop) {
      groups.push({ start, end: i + 1 });
      start = i + 1;
      chars = 0;
    }
  }
  return groups;
}

/** Варіанти в іншому порядку: інакше правильна відповідь завжди перша. */
export function shuffleQuestion(rng: Rng, question: ReadingQuestion): ReadingQuestion {
  const order = shuffle(
    rng,
    question.options.map((_, i) => i),
  );
  return {
    ...question,
    options: order.map((i) => question.options[i] as string),
    answer: order.indexOf(question.answer),
  };
}

/**
 * Уривок із книги для вправи: суцільні абзаци, разом близько `target` слів. null — розділ
 * закороткий або складається з заголовків і картинок.
 */
export function pickPassage(
  rng: Rng,
  blocks: readonly Block[],
  target = 220,
  /** Для пошуку по тексту один абзац нічого не дає. */
  minParagraphs = 1,
): { start: number; paragraphs: string[] } | null {
  const options: { start: number; paragraphs: string[] }[] = [];
  for (let start = 0; start < blocks.length; start++) {
    const paragraphs: string[] = [];
    let words = 0;
    for (
      let i = start;
      i < blocks.length && (words < target * 0.8 || paragraphs.length < minParagraphs);
      i++
    ) {
      const b = blocks[i] as Block;
      if (b.t !== "p" && b.t !== "quote") break;
      paragraphs.push(b.x.replace(/\s+/g, " ").trim());
      words += countWords(b.x);
    }
    if (words >= target * 0.8 && words <= target * 2 && paragraphs.length >= minParagraphs)
      options.push({ start, paragraphs });
  }
  return options.length ? (options[randInt(rng, 0, options.length - 1)] ?? null) : null;
}

/** Відповідь моделі → питання; усе, що не схоже на питання з чотирма варіантами, відкидаємо. */
export function parseQuestions(raw: unknown, paragraphs: number): ReadingQuestion[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): ReadingQuestion[] => {
    if (typeof r !== "object" || r === null) return [];
    const x = r as Record<string, unknown>;
    const q = typeof x.q === "string" ? x.q.trim() : "";
    const options = Array.isArray(x.options) ? x.options.map((o) => String(o).trim()) : [];
    const answer = Number(x.answer);
    const paragraph = Number(x.p);
    const ok =
      q !== "" &&
      options.length === 4 &&
      options.every(Boolean) &&
      new Set(options).size === 4 &&
      Number.isInteger(answer) &&
      answer >= 0 &&
      answer < 4 &&
      Number.isInteger(paragraph) &&
      paragraph >= 0 &&
      paragraph < paragraphs;
    return ok ? [{ q, options, answer, paragraph }] : [];
  });
}

export { READING_TEXTS } from "./texts";
