/** Текст огляду агента: виділення «Що далі» й копія на цьому пристрої. */

export interface ReviewText {
  text: string;
  /** Кроки з «Що далі», уже додані задачами. */
  added: string[];
}

const HEADING =
  /^[\s#*_]*(?:що далі|наступні кроки|next(?: steps)?|what['’]s next)[\s*_]*:?[\s*_]*$/i;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const MAX_STEPS = 5;

const plain = (s: string) =>
  s
    .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\[[ x]\]\s+/i, "")
    .trim();

/** Список під останнім рядком «Що далі:» — кроки; решта — текст огляду. Немає списку — усе текст. */
export function splitNext(text: string): { body: string; steps: string[] } {
  const lines = text.split("\n");
  const at = lines.findLastIndex((l) => HEADING.test(l));
  if (at < 0) return { body: text.trim(), steps: [] };
  const steps: string[] = [];
  let end = at + 1;
  for (; end < lines.length; end++) {
    const line = lines[end] as string;
    if (line.trim() === "") continue;
    const step = BULLET.exec(line)?.[1];
    if (step === undefined) break;
    const title = plain(step);
    if (title && !steps.includes(title)) steps.push(title);
  }
  if (steps.length === 0) return { body: text.trim(), steps };
  const body = [lines.slice(0, at), lines.slice(end)]
    .map((part) => part.join("\n").trim())
    .filter(Boolean)
    .join("\n\n");
  return { body, steps: steps.slice(0, MAX_STEPS) };
}

const KEY = "workspace.reviewTexts";
const KEEP = 12;

/** Останні огляди за ключем `період:дата` — лише на цьому пристрої; повний текст є в розмові. */
export function createReviewStore(storage: Pick<Storage, "getItem" | "setItem"> | null) {
  const load = (): [string, ReviewText][] => {
    try {
      const v: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
      return Array.isArray(v) ? (v as [string, ReviewText][]) : [];
    } catch {
      return [];
    }
  };
  return {
    get: (key: string): ReviewText | null => load().find(([k]) => k === key)?.[1] ?? null,
    set(key: string, value: ReviewText) {
      const next = [[key, value], ...load().filter(([k]) => k !== key)].slice(0, KEEP);
      try {
        storage?.setItem(KEY, JSON.stringify(next));
      } catch (e) {
        console.warn("workspace: the review is not kept on this device", e);
      }
    },
  };
}

export const reviewStore = createReviewStore(globalThis.localStorage ?? null);
