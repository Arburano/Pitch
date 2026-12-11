import type { ItemEntry } from "@study/vault";

/** Найкращий абзац запису під питання. */
export interface Passage {
  entry: ItemEntry;
  text: string;
  score: number;
}

// Same list as the Flutter app (local_search.dart).
const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "was",
  "what",
  "how",
  "why",
  "who",
  "which",
  "with",
  "that",
  "this",
  "from",
  "about",
  "did",
  "does",
  "have",
  "has",
  "you",
  "your",
  "can",
  "could",
  "should",
  "there",
  "their",
  "when",
  "where",
  "into",
  "any",
  "all",
  "some",
  "saved",
  "save",
  "me",
  "my",
  "is",
  "in",
  "of",
  "to",
  "on",
  "it",
  "be",
  "do",
  "or",
  "an",
  "as",
  "at",
  "by",
  "що",
  "як",
  "чому",
  "хто",
  "який",
  "яка",
  "які",
  "яке",
  "де",
  "коли",
  "це",
  "та",
  "і",
  "й",
  "на",
  "до",
  "по",
  "за",
  "про",
  "від",
  "для",
  "не",
  "чи",
  "або",
  "але",
  "мені",
  "мої",
  "мій",
  "моя",
  "є",
  "було",
  "був",
  "була",
  "ми",
  "ви",
  "він",
  "вона",
  "вони",
  "ще",
  "вже",
  "так",
  "там",
  "тут",
  "із",
  "зі",
]);

const WS = /[ \t\n\r\f\v]+/;

/** Lowercase; слова з 2+ символів із `[\p{L}\p{N}']`. */
export function tokenize(s: string): string[] {
  return (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((t) => t.length >= 2);
}

function haystack(e: ItemEntry): string {
  const i = e.item;
  return [
    e.title ?? "",
    e.fullText,
    i.userNote ?? "",
    i.url ?? "",
    i.aiSummary ?? "",
    i.tags.join(" "),
    i.keyPoints.join(" "),
    i.media.map((m) => m.name).join(" "),
  ]
    .join("\n")
    .toLowerCase();
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.substring(0, max).trimEnd()}…` : s;
}

/** Записи, де кожне слово запиту є підрядком; порядок входу зберігається. */
export function findItems(entries: ItemEntry[], query: string): ItemEntry[] {
  const words = query.toLowerCase().split(WS).filter(Boolean);
  if (words.length === 0) return [];
  return entries.filter((e) => {
    const hay = haystack(e);
    return words.every((w) => hay.includes(w));
  });
}

/** По одному найкращому абзацу на запис (light BM25), за score спадно. */
export function passagesFor(entries: ItemEntry[], question: string, limit = 6): Passage[] {
  const terms = [...new Set(tokenize(question).filter((t) => !STOP_WORDS.has(t)))];
  if (terms.length === 0) return [];
  const hays = entries.map(haystack);
  const idf = new Map<string, number>();
  for (const t of terms) {
    const df = hays.filter((h) => h.includes(t)).length;
    idf.set(t, df === 0 ? 0 : 1 + entries.length / df);
  }

  const out: Passage[] = [];
  for (const entry of entries) {
    const paras = [entry.title, ...entry.fullText.split(/\n\s*\n/), entry.item.userNote]
      .map((p) => (p ?? "").trim())
      .filter((p) => p !== "");
    let best = -1;
    let bestScore = 0;
    paras.forEach((p, idx) => {
      const low = p.toLowerCase();
      let score = 0;
      for (const t of terms) if (low.includes(t)) score += idf.get(t) ?? 0;
      if (score === 0) return;
      score /= 1 + p.length / 1200;
      if (score > bestScore) {
        bestScore = score;
        best = idx;
      }
    });
    if (best < 0) continue;
    const para = paras[best] as string;
    const next = paras[best + 1];
    const text = para.length < 160 && next !== undefined ? `${para}\n${next}` : para;
    out.push({ entry, text: clip(text, 420), score: bestScore });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}
