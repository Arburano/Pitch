import type { Cue } from "../subtitles/parse";
import { tokenize } from "../subtitles/tokenize";

/** Скільки найчастіших слів людина вже знає (вибір у налаштуваннях). */
export const KNOWN_TOP_OPTIONS = [500, 1000, 2000, 4000, 8000] as const;
export const DEFAULT_KNOWN_TOP = 2000;

/** learning — у картках, new — ще незнайоме, known — знайоме, other — ім'я чи слово поза словником. */
export type WordStatus = "new" | "learning" | "known" | "other";
export type SavedStatus = "unknown" | "learning" | "known" | "ignored";

export function wordStatus(
  info: { rank: number | null } | undefined,
  saved: SavedStatus | undefined,
  knownTop: number,
): WordStatus {
  if (saved === "learning" || saved === "unknown") return "learning";
  if (saved === "known" || saved === "ignored") return "known";
  if (!info) return "other";
  return info.rank !== null && info.rank <= knownTop ? "known" : "new";
}

/** Усі різні слова тексту (нормалізовані), у порядку появи; числа пропускаємо. */
export function distinctWords(texts: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const text of texts)
    for (const t of tokenize(text)) if (t.kind === "word" && !/^\d/.test(t.norm)) seen.add(t.norm);
  return [...seen];
}

/** Репліки, де нове слово трапляється вперше, — риски на шкалі часу. */
export function firstNewCues(
  cues: readonly Pick<Cue, "index" | "start" | "text">[],
  statusOf: (norm: string) => WordStatus | undefined,
): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  for (const cue of cues) {
    let fresh = false;
    for (const t of tokenize(cue.text)) {
      if (t.kind !== "word" || seen.has(t.norm)) continue;
      seen.add(t.norm);
      if (statusOf(t.norm) === "new") fresh = true;
    }
    if (fresh) out.push(cue.start);
  }
  return out;
}

export interface Coverage {
  /** Частка слів тексту (з повторами), які вже знаєш або вчиш. */
  known: number;
  /** Нові слова за кількістю появ. */
  fresh: { norm: string; count: number }[];
}

/** Наскільки текст знайомий: слова поза словником (імена) не рахуються. */
export function coverage(
  texts: Iterable<string>,
  statusOf: (norm: string) => WordStatus | undefined,
): Coverage {
  let total = 0;
  let known = 0;
  const fresh = new Map<string, number>();
  for (const text of texts)
    for (const t of tokenize(text)) {
      const status = t.kind === "word" ? statusOf(t.norm) : undefined;
      if (!status || status === "other") continue;
      total++;
      if (status === "new") fresh.set(t.norm, (fresh.get(t.norm) ?? 0) + 1);
      else known++;
    }
  return {
    known: total ? known / total : 1,
    fresh: [...fresh].map(([norm, count]) => ({ norm, count })).sort((a, b) => b.count - a.count),
  };
}

/** Речення з пропуском на місці слова (для картки «згадай слово»); null — слова в реченні немає. */
export function gapSentence(
  sentence: string,
  surface: string,
): { before: string; answer: string; after: string } | null {
  const at = sentence.toLowerCase().indexOf(surface.toLowerCase());
  if (at < 0 || !surface) return null;
  return {
    before: sentence.slice(0, at),
    answer: sentence.slice(at, at + surface.length),
    after: sentence.slice(at + surface.length),
  };
}

/** Чи збігається введене слово: без регістру, крайніх пробілів і різних апострофів. */
export function sameAnswer(typed: string, answer: string): boolean {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFC")
      .replace(/[’‘`]/g, "'")
      .replace(/[^\p{L}\p{N}' -]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  return clean(typed) !== "" && clean(typed) === clean(answer);
}
