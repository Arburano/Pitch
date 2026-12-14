import type { QuickToken } from "@study/workspace-module";

export interface Segment {
  text: string;
  token: QuickToken | null;
}

/** Розбиває текст на звичайні фрагменти й розпізнані токени (для підсвічування в полі). */
export function quickSegments(text: string, tokens: readonly QuickToken[]): Segment[] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const tk of sorted) {
    if (tk.start < at || tk.end > text.length) continue;
    if (tk.start > at) out.push({ text: text.slice(at, tk.start), token: null });
    out.push({ text: text.slice(tk.start, tk.end), token: tk });
    at = tk.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), token: null });
  return out;
}

/**
 * Швидка дата: прибирає розпізнані дати (а для «Без дати» — і час, повтор) і дописує слово.
 * `word = null` — «Без дати».
 */
export function withQuickDate(
  text: string,
  tokens: readonly QuickToken[],
  word: string | null,
): string {
  const drop = tokens
    .filter(
      (tk) => tk.kind === "date" || (word === null && (tk.kind === "time" || tk.kind === "repeat")),
    )
    .sort((a, b) => b.start - a.start);
  let out = text;
  for (const tk of drop) out = out.slice(0, tk.start) + out.slice(tk.end);
  out = out.replace(/\s{2,}/g, " ").trim();
  return word ? `${word} ${out}`.trim() : out;
}
