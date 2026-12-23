import type { Level5 } from "./adaptive";
import { type Rng, randInt, shuffle } from "./random";

/** «Знайди відмінності» (увага): дві сітки символів, справа змінено кілька клітинок. */
export const DIFF_SYMBOLS = 8;
export const DIFF_ROUNDS = 3;

export const DIFF_LEVELS: Record<Level5, { size: number; diffs: number }> = {
  1: { size: 4, diffs: 3 },
  2: { size: 5, diffs: 4 },
  3: { size: 6, diffs: 5 },
  4: { size: 7, diffs: 6 },
  5: { size: 7, diffs: 8 },
};

export interface DiffRound {
  size: number;
  left: number[];
  right: number[];
  /** Індекси клітинок, що відрізняються (за зростанням). */
  diffs: number[];
}

export function diffRound(rng: Rng, level: Level5): DiffRound {
  const { size, diffs: count } = DIFF_LEVELS[level];
  const left = Array.from({ length: size * size }, () => randInt(rng, 0, DIFF_SYMBOLS - 1));
  const right = [...left];
  const diffs = shuffle(
    rng,
    left.map((_, i) => i),
  )
    .slice(0, count)
    .sort((a, b) => a - b);
  for (const i of diffs) {
    let symbol = randInt(rng, 0, DIFF_SYMBOLS - 1);
    while (symbol === left[i]) symbol = randInt(rng, 0, DIFF_SYMBOLS - 1);
    right[i] = symbol;
  }
  return { size, left, right, diffs };
}
