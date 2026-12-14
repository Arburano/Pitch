/**
 * Повнотекстовий пошук у пам'яті: токенізація uk/en, інвертований індекс, ранжування
 * (назва > заголовок > тіло), префікс для останнього слова запиту, уривки з позиціями збігів.
 */

const APOSTROPHES = /['’ʼ`‘]/g;
const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’ʼ`‘][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu;

/** Літери, де діакритика — частина літери (uk): не зливаються з `и`, `і`, `г`. */
const KEEP = new Set(["й", "ї", "ґ"]);

/**
 * Нижній регістр (після NFKC), без апострофів (`' ’ ʼ`), без діакритики латиниці й інших
 * акцентів (`café` → `cafe`), але українські `й`, `ї`, `ґ` лишаються окремими літерами.
 */
export function normalizeWord(word: string): string {
  let out = "";
  for (const ch of word.normalize("NFKC").toLowerCase().replace(APOSTROPHES, "")) {
    out += KEEP.has(ch) ? ch : ch.normalize("NFD").replace(/\p{M}/gu, "");
  }
  return out;
}

export interface WordSpan {
  start: number;
  end: number;
  token: string;
}

export function wordSpans(text: string): WordSpan[] {
  const out: WordSpan[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const token = normalizeWord(m[0]);
    if (token !== "") out.push({ start: m.index, end: m.index + m[0].length, token });
  }
  return out;
}

export function tokenize(text: string): string[] {
  return wordSpans(text).map((w) => w.token);
}

export interface SearchDoc {
  title: string;
  headings: string[];
  body: string;
}

interface DocStats {
  title: Map<string, number>;
  heading: Map<string, number>;
  body: Map<string, number>;
}

function counts(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
}

export interface ParsedQuery {
  /** Слова запиту (нормалізовані). */
  tokens: string[];
  /** Останнє слово шукається як префікс (запит не закінчується пробілом). */
  prefixLast: boolean;
}

export function parseQuery(query: string): ParsedQuery {
  const tokens = tokenize(query);
  return { tokens, prefixLast: tokens.length > 0 && !/\s$/.test(query) };
}

/** Чи збігається слово тексту з якимось словом запиту. */
export function queryMatcher(q: ParsedQuery): (token: string) => boolean {
  const exact = new Set(q.prefixLast ? q.tokens.slice(0, -1) : q.tokens);
  const prefix = q.prefixLast ? q.tokens[q.tokens.length - 1] : undefined;
  return (t) => exact.has(t) || (prefix !== undefined && t.startsWith(prefix));
}

export interface ScoredDoc {
  id: string;
  score: number;
}

const W_TITLE = 10;
const W_HEADING = 4;
const W_BODY = 1;

export class SearchIndex {
  private readonly docs = new Map<string, DocStats>();
  private readonly postings = new Map<string, Set<string>>();

  get size(): number {
    return this.docs.size;
  }

  add(id: string, doc: SearchDoc): void {
    this.remove(id);
    const stats: DocStats = {
      title: counts(tokenize(doc.title)),
      heading: counts(doc.headings.flatMap(tokenize)),
      body: counts(tokenize(doc.body)),
    };
    this.docs.set(id, stats);
    for (const field of [stats.title, stats.heading, stats.body]) {
      for (const t of field.keys()) {
        let set = this.postings.get(t);
        if (!set) {
          set = new Set();
          this.postings.set(t, set);
        }
        set.add(id);
      }
    }
  }

  remove(id: string): void {
    const stats = this.docs.get(id);
    if (!stats) return;
    this.docs.delete(id);
    for (const field of [stats.title, stats.heading, stats.body]) {
      for (const t of field.keys()) {
        const set = this.postings.get(t);
        set?.delete(id);
        if (set && set.size === 0) this.postings.delete(t);
      }
    }
  }

  clear(): void {
    this.docs.clear();
    this.postings.clear();
  }

  /** Усі слова запиту мають знайтися (AND). Результат — за спаданням оцінки. */
  search(q: ParsedQuery, accept: (id: string) => boolean = () => true): ScoredDoc[] {
    if (q.tokens.length === 0) return [];
    const expansions = q.tokens.map((tok, i) => {
      if (!(q.prefixLast && i === q.tokens.length - 1)) {
        return this.postings.has(tok) ? [tok] : [];
      }
      const out: string[] = [];
      for (const t of this.postings.keys()) if (t.startsWith(tok)) out.push(t);
      return out;
    });
    if (expansions.some((e) => e.length === 0)) return [];

    let candidates = null as Set<string> | null;
    for (const exp of expansions) {
      const union = new Set<string>();
      for (const t of exp) for (const id of this.postings.get(t) ?? []) union.add(id);
      candidates =
        candidates === null ? union : new Set([...candidates].filter((id) => union.has(id)));
      if (candidates.size === 0) return [];
    }

    const out: ScoredDoc[] = [];
    for (const id of candidates ?? []) {
      if (!accept(id)) continue;
      const stats = this.docs.get(id);
      if (!stats) continue;
      let score = 0;
      q.tokens.forEach((tok, i) => {
        let best = 0;
        for (const t of expansions[i] ?? []) {
          const exactness = t === tok ? 1 : 0.7;
          const s =
            W_TITLE * Math.min(stats.title.get(t) ?? 0, 1) +
            W_HEADING * Math.min(stats.heading.get(t) ?? 0, 2) +
            W_BODY * Math.log2(1 + (stats.body.get(t) ?? 0));
          best = Math.max(best, s * exactness);
        }
        score += best;
      });
      // Уся назва = запит.
      const titleTokens = [...stats.title.keys()];
      if (
        titleTokens.length === q.tokens.length &&
        q.tokens.every((t, i) => titleTokens[i] === t)
      ) {
        score += W_TITLE * 2;
      }
      out.push({ id, score });
    }
    return out.sort((a, b) => b.score - a.score);
  }
}

export interface Snippet {
  text: string;
  /** Початок уривку в тілі нотатки (без «…»), щоб відкрити нотатку в місці збігу. */
  offset: number;
  /** Збіги в `text`: `[start, end)`. */
  ranges: Array<[number, number]>;
}

/** Діапазони збігів у рядку (для підсвітки назви). */
export function matchRanges(
  text: string,
  match: (token: string) => boolean,
): Array<[number, number]> {
  return wordSpans(text)
    .filter((w) => match(w.token))
    .map((w) => [w.start, w.end]);
}

/**
 * До `max` уривків ±`radius` символів навколо збігів, що не перекриваються.
 * Переноси рядків замінюються пробілами (позиції не зсуваються).
 */
export function makeSnippets(
  text: string,
  match: (token: string) => boolean,
  max = 2,
  radius = 60,
): Snippet[] {
  const hits = wordSpans(text).filter((w) => match(w.token));
  const out: Snippet[] = [];
  let coveredTo = -1;
  for (const hit of hits) {
    if (out.length >= max) break;
    if (hit.start < coveredTo) continue;
    let s = Math.max(0, hit.start - radius);
    let e = Math.min(text.length, hit.end + radius);
    // Не різати слова на краях.
    while (s > 0 && s < hit.start && /[\p{L}\p{N}]/u.test(text[s - 1] ?? "")) s++;
    while (e < text.length && e > hit.end && /[\p{L}\p{N}]/u.test(text[e] ?? "")) e--;
    const lead = s > 0 ? "…" : "";
    const tail = e < text.length ? "…" : "";
    const raw = text.slice(s, e).replace(/[\r\n\t]/g, " ");
    const ranges = hits
      .filter((h) => h.start >= s && h.end <= e)
      .map((h): [number, number] => [h.start - s + lead.length, h.end - s + lead.length]);
    out.push({ text: lead + raw + tail, offset: s, ranges });
    coveredTo = e;
  }
  return out;
}
