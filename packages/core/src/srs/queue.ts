import type { SrsState } from "./scheduler";

/** Скільки нових карток знайомити за день. */
export const NEW_PER_DAY = 15;
/** Картка, що вчиться, з'являється раніше свого часу, якщо інших не лишилось. */
export const LEARN_AHEAD_MS = 20 * 60_000;

type Queued = Pick<SrsState, "due" | "state"> & { createdAt: number };

const learning = (c: Queued) => c.state === 1 || c.state === 3;

/**
 * Черга на зараз: спершу ті, що вчаться і вже дочекались, далі повторення (найдавніше
 * прострочені першими), між ними — нові: одна на кожні три повторення.
 */
export function buildQueue<T extends Queued>(
  cards: readonly T[],
  now: number,
  newToday = 0,
  newPerDay = NEW_PER_DAY,
): T[] {
  const byDue = (a: T, b: T) => a.due - b.due;
  const steps = cards.filter((c) => learning(c) && c.due <= now).sort(byDue);
  const reviews = cards.filter((c) => c.state === 2 && c.due <= now).sort(byDue);
  const fresh = cards
    .filter((c) => c.state === 0)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, Math.max(0, newPerDay - newToday));
  const out = [...steps];
  let n = 0;
  for (const card of reviews) {
    out.push(card);
    if (++n % 3 === 0) {
      const next = fresh.shift();
      if (next) out.push(next);
    }
  }
  out.push(...fresh);
  if (out.length > 0) return out;
  return cards.filter((c) => learning(c) && c.due <= now + LEARN_AHEAD_MS).sort(byDue);
}
