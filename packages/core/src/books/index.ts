/**
 * Внутрішній формат книги: розділи з блоків звичайного тексту. Файл (EPUB, PDF…) перетворюється
 * один раз при додаванні (`packages/books`), далі читалка, виділення й пошук працюють з цим.
 * HTML тут немає: чужа розмітка не доходить до екрана.
 */
export type SpanKind = "b" | "i" | "code" | "sup";
/** Формат частини тексту блока: [початок, кінець). */
export interface Span {
  s: number;
  e: number;
  k: SpanKind;
}
export type Block =
  | { t: "p" | "li" | "quote" | "code"; x: string; m?: Span[] }
  | { t: "h"; x: string; l: number; m?: Span[] }
  | { t: "img"; src: string; x: string }
  | { t: "hr"; x: "" };

export interface BookSection {
  title: string;
  /** 1 — розділ, 2+ — вкладений. */
  level: number;
  blocks: Block[];
}

export type BookFormat = "epub" | "fb2" | "pdf" | "docx" | "md" | "txt";

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’ʼ-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

export const sectionWords = (blocks: readonly Block[]): number =>
  blocks.reduce((n, b) => n + (b.t === "img" ? 0 : countWords(b.x)), 0);

/** Довший розділ ділиться: телефон малює його довго, а «ще 3 години» нікого не тішить. */
const MAX_SECTION_WORDS = 6000;

/** Розрізати надто довгі розділи по підзаголовках, а де їх немає — по абзацах. */
export function splitLong(
  sections: readonly BookSection[],
  max = MAX_SECTION_WORDS,
): BookSection[] {
  const out: BookSection[] = [];
  for (const section of sections) {
    const total = sectionWords(section.blocks);
    if (total <= max * 1.25) {
      out.push(section);
      continue;
    }
    const parts: Block[][] = [[]];
    let words = 0;
    for (const block of section.blocks) {
      const size = block.t === "img" ? 0 : countWords(block.x);
      const heading = block.t === "h" && words > max * 0.5;
      if ((words + size > max || heading) && words > 0) {
        parts.push([]);
        words = 0;
      }
      parts.at(-1)?.push(block);
      words += size;
    }
    parts.forEach((blocks, i) => {
      const first = blocks[0];
      const own = i > 0 && first?.t === "h" ? first.x : null;
      out.push({
        title: own ?? (i === 0 ? section.title : `${section.title} (${i + 1})`),
        level: i === 0 ? section.level : section.level + 1,
        blocks,
      });
    });
  }
  return out;
}

/** Мова тексту за літерами й частими словами; null — не зрозуміло. */
export function guessBookLang(text: string): string | null {
  const sample = text.slice(0, 20_000).toLowerCase();
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 20) return null;
  const cyr = sample.match(/[а-яёіїєґ]/g)?.length ?? 0;
  if (cyr / letters > 0.5) {
    const uk = sample.match(/[іїєґ]/g)?.length ?? 0;
    const ru = sample.match(/[ыэёъ]/g)?.length ?? 0;
    return uk >= ru ? "uk" : "ru";
  }
  const words = sample.match(/\p{L}+/gu) ?? [];
  const common: Record<string, string[]> = {
    en: ["the", "and", "of", "to", "that", "is", "was"],
    de: ["der", "die", "und", "das", "nicht", "ist", "ein"],
    fr: ["le", "les", "des", "et", "est", "une", "que"],
    es: ["el", "los", "que", "y", "una", "por", "del"],
    pl: ["się", "nie", "jest", "że", "na", "do", "to"],
    it: ["il", "che", "di", "gli", "una", "per", "è"],
  };
  let best: [string, number] | null = null;
  for (const [lang, list] of Object.entries(common)) {
    const n = words.filter((w) => list.includes(w)).length / words.length;
    if (!best || n > best[1]) best = [lang, n];
  }
  return best && best[1] > 0.04 ? best[0] : null;
}

/** Місце в книзі: розділ, блок і зсув у тексті блока. */
export interface TextRange {
  startBlock: number;
  startOffset: number;
  endBlock: number;
  endOffset: number;
}

/** Підпис картинки — не текст книги: його не можна виділити. */
const plain = (b: Block | undefined): string => (!b || b.t === "img" ? "" : b.x);

/** Текст діапазону; блоки — через новий рядок. */
export function rangeText(blocks: readonly Block[], r: TextRange): string {
  const out: string[] = [];
  for (let i = r.startBlock; i <= r.endBlock; i++) {
    const text = plain(blocks[i]);
    out.push(
      text.slice(
        i === r.startBlock ? r.startOffset : 0,
        i === r.endBlock ? r.endOffset : undefined,
      ),
    );
  }
  return out.filter(Boolean).join("\n");
}

/** Обрізати пробіли по краях виділення, щоб цитата починалась зі слова. null — порожнє. */
export function trimRange(blocks: readonly Block[], range: TextRange): TextRange | null {
  const r = { ...range };
  const text = (i: number) => plain(blocks[i]);
  while (r.startBlock < r.endBlock && !text(r.startBlock).slice(r.startOffset).trim()) {
    r.startBlock++;
    r.startOffset = 0;
  }
  while (r.endBlock > r.startBlock && !text(r.endBlock).slice(0, r.endOffset).trim()) {
    r.endBlock--;
    r.endOffset = text(r.endBlock).length;
  }
  while (/\s/.test(text(r.startBlock).charAt(r.startOffset))) r.startOffset++;
  while (r.endOffset > 0 && /\s/.test(text(r.endBlock).charAt(r.endOffset - 1))) r.endOffset--;
  return rangeText(blocks, r).trim() ? r : null;
}

/**
 * Знайти цитату в тексті розділу: зазвичай вона там, де й була; якщо перетворення книги
 * змінилось — шукаємо сам текст. null — цитати в розділі немає (лишається у списку нотаток).
 */
export function anchorQuote(
  blocks: readonly Block[],
  range: TextRange,
  quote: string,
): TextRange | null {
  if (rangeText(blocks, range) === quote) return range;
  const parts = quote.split("\n");
  for (let i = 0; i + parts.length <= blocks.length; i++) {
    const first = parts[0] ?? "";
    const at = blocks[i]?.x.lastIndexOf(first) ?? -1;
    if (at < 0) continue;
    const last = i + parts.length - 1;
    const candidate: TextRange = {
      startBlock: i,
      startOffset: at,
      endBlock: last,
      endOffset: parts.length === 1 ? at + first.length : (parts.at(-1)?.length ?? 0),
    };
    if (rangeText(blocks, candidate) === quote) return candidate;
  }
  return null;
}

/** Слово під пальцем: межі в тексті блока; null — між словами. */
export function wordAt(text: string, offset: number): { start: number; end: number } | null {
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’\-‐][\p{L}\p{N}]+)*/gu)) {
    const end = m.index + m[0].length;
    if (offset < m.index) return null;
    if (offset <= end) return { start: m.index, end };
  }
  return null;
}

/** Речення навколо місця — контекст для картки слова. Дуже довге обрізається біля слова. */
export function sentenceAt(text: string, start: number, end: number, max = 320): string {
  let from = 0;
  let to = text.length;
  for (const m of text.matchAll(/[.!?…]+["”»’)]*\s+|\n/g)) {
    const at = m.index + m[0].length;
    if (at <= start) from = at;
    else if (m.index >= end) {
      to = at;
      break;
    }
  }
  if (to - from > max) {
    from = Math.max(from, text.lastIndexOf(" ", Math.max(0, start - max / 2)) + 1);
    const cut = text.indexOf(" ", end + max / 2);
    to = Math.min(to, cut < 0 ? text.length : cut);
  }
  return text.slice(from, to).trim();
}

export interface Segment {
  text: string;
  start: number;
  /** Формат тексту. */
  kinds: SpanKind[];
  /** Виділення, які накривають цю частину, від старішого. */
  marks: string[];
}

/** Поділити текст блока на частини з однаковим форматом і однаковими виділеннями. */
export function segments(
  block: Block,
  index: number,
  marks: readonly (TextRange & { id: string })[],
): Segment[] {
  const length = block.x.length;
  const spans = "m" in block ? (block.m ?? []) : [];
  const here = marks.flatMap((m) =>
    index < m.startBlock || index > m.endBlock
      ? []
      : [
          {
            id: m.id,
            s: index === m.startBlock ? m.startOffset : 0,
            e: index === m.endBlock ? m.endOffset : length,
          },
        ],
  );
  const cuts = new Set([0, length]);
  for (const r of [...spans, ...here])
    for (const at of [r.s, r.e]) cuts.add(Math.min(length, Math.max(0, at)));
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [s, e] = [points[i] as number, points[i + 1] as number];
    out.push({
      text: block.x.slice(s, e),
      start: s,
      kinds: spans.filter((r) => r.s <= s && r.e >= e).map((r) => r.k),
      marks: here.filter((r) => r.s <= s && r.e >= e).map((r) => r.id),
    });
  }
  return out;
}

/** Частка прочитаного за словами: попередні розділи цілком і поточний — до цього блока. */
export function bookProgress(
  sizes: readonly number[],
  section: number,
  blocks: readonly Block[],
  block: number,
): number {
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  const before = sizes.slice(0, section).reduce((a, b) => a + b, 0);
  return Math.min(1, (before + sectionWords(blocks.slice(0, block))) / total);
}

/** Звичайна швидкість уважного читання, поки немає власних замірів. */
export const DEFAULT_WPM = 200;
export const readingMinutes = (words: number, wpm = DEFAULT_WPM): number =>
  Math.max(1, Math.round(words / Math.max(50, wpm)));

export interface SearchHit {
  block: number;
  start: number;
  /** Уривок навколо збігу. */
  before: string;
  match: string;
  after: string;
}

/** Пошук у розділі без регістру; різні апострофи вважаються одним. */
export function searchBlocks(blocks: readonly Block[], query: string, limit = 20): SearchHit[] {
  const fold = (s: string) => s.toLowerCase().replace(/[’ʼ`]/g, "'");
  const needle = fold(query.trim());
  const hits: SearchHit[] = [];
  if (needle.length < 2) return hits;
  for (const [block, b] of blocks.entries()) {
    const text = fold(b.x);
    let at = text.indexOf(needle);
    while (at >= 0) {
      const from = Math.max(0, at - 40);
      hits.push({
        block,
        start: at,
        before: `${from > 0 ? "…" : ""}${b.x.slice(from, at)}`,
        match: b.x.slice(at, at + needle.length),
        after: b.x.slice(at + needle.length, at + needle.length + 60),
      });
      if (hits.length >= limit) return hits;
      at = text.indexOf(needle, at + needle.length);
    }
  }
  return hits;
}

export interface ExportMark {
  section: number | null;
  startBlock: number | null;
  startOffset: number | null;
  quote: string | null;
  kind: string;
  note: string | null;
}

/** Порядок у книзі: нотатка до книги, далі розділи; у розділі — нотатка до нього, потім цитати. */
export function byPlace(a: ExportMark, b: ExportMark): number {
  return (
    (a.section ?? -1) - (b.section ?? -1) ||
    (a.startBlock ?? -1) - (b.startBlock ?? -1) ||
    (a.startOffset ?? -1) - (b.startOffset ?? -1)
  );
}

/** Цитати й нотатки книги у Markdown. */
export function marksToMarkdown(
  book: { title: string; author: string | null },
  titles: readonly string[],
  marks: readonly ExportMark[],
  kindLabel: (kind: string) => string,
): string {
  const out = [`# ${book.title}`];
  if (book.author) out.push(book.author);
  let section: number | null | undefined;
  for (const m of [...marks].sort(byPlace)) {
    if (m.section !== section) {
      section = m.section;
      if (section !== null) out.push(`## ${titles[section] ?? section + 1}`);
    }
    if (m.quote) {
      out.push(m.quote.replace(/^/gm, "> "));
      out.push(m.note ? `**${kindLabel(m.kind)}.** ${m.note}` : `**${kindLabel(m.kind)}.**`);
    } else if (m.note) out.push(m.note);
  }
  return `${out.join("\n\n")}\n`;
}
export * from "./study";
