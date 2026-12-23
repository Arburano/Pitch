import type { Block } from "./index";

/** Абзац, на який спирається теза: без нього відповідь моделі не показуємо. */
export interface Grounded {
  block: number;
  quote: string;
}
export interface Thesis extends Grounded {
  claim: string;
  /** Питання, відповідь на яке — ця теза: з нього виходить картка. */
  question: string;
}
export interface WeakPoint extends Grounded {
  text: string;
}
export interface Term extends Grounded {
  term: string;
  meaning: string;
}
export interface ChapterStudy {
  theses: Thesis[];
  weak: WeakPoint[];
  terms: Term[];
}

/** Текст розділу з номерами абзаців, щоб модель могла послатися на місце. */
export function numberedText(blocks: readonly Block[]): string {
  return blocks
    .flatMap((b, i) => (b.t === "img" || b.t === "hr" ? [] : [`[${i}] ${b.x.replace(/\n/g, " ")}`]))
    .join("\n");
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’ʼ`‘]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();

/** Де в розділі стоїть дослівний уривок; спершу у названому абзаці. null — модель його вигадала. */
export function findQuote(blocks: readonly Block[], quote: string, hint: number): number | null {
  const needle = fold(quote);
  if (needle.length < 8) return null;
  const has = (i: number) => {
    const b = blocks[i];
    return b !== undefined && b.t !== "img" && ` ${fold(b.x)} `.includes(` ${needle} `);
  };
  if (has(hint)) return hint;
  const at = blocks.findIndex((_, i) => has(i));
  return at < 0 ? null : at;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const rows = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : [];

/** Відповідь моделі → розбір розділу, лише з тим, що справді є в тексті. */
export function parseChapterStudy(
  raw: Record<string, unknown>,
  blocks: readonly Block[],
): ChapterStudy {
  const grounded = <T>(list: unknown, make: (r: Record<string, unknown>) => T | null) =>
    rows(list).flatMap((r): (T & Grounded)[] => {
      const quote = str(r.quote);
      const block = findQuote(blocks, quote, Number(r.p));
      const made = make(r);
      return block === null || !made ? [] : [{ ...made, block, quote }];
    });
  return {
    theses: grounded(raw.theses, (r) => {
      const claim = str(r.claim);
      return claim ? { claim, question: str(r.question) } : null;
    }),
    weak: grounded(raw.weak, (r) => {
      const text = str(r.text);
      return text ? { text } : null;
    }),
    terms: grounded(raw.terms, (r) => {
      const term = str(r.term);
      const meaning = str(r.meaning);
      return term && meaning ? { term, meaning } : null;
    }),
  };
}

export interface RecallItem {
  covered: boolean;
  note: string;
}

/** Що з тез прозвучало в переказі. Про яку модель промовчала — вважаємо пропущеною. */
export function parseRecall(raw: Record<string, unknown>, count: number): RecallItem[] {
  const items = rows(raw.items);
  return Array.from({ length: count }, (_, i) => {
    const r = items.find((x) => Number(x.n) === i + 1);
    return { covered: r?.covered === true, note: str(r?.note) };
  });
}
