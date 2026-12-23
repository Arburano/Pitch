import type { ExerciseId } from "./exercises";

/**
 * Адаптивна складність: стартовий рівень наступної спроби — з останньої.
 * Рівень зберігається в training_attempt.level; значення залежить від вправи
 * (Корсі й числа навпаки — початкова довжина, «Останні N» — N, решта — крок шкали).
 * Шкалу можна лише продовжувати вгору: рівень 2 торік і сьогодні має означати те саме.
 */
export interface LastAttempt {
  score: number;
  level: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Scale {
  /** Перша спроба. */
  start: number;
  lo: number;
  hi: number;
  /** З якого результату рівень росте і за якого падає; для секунд менше — краще. */
  up: number;
  down: number;
}

const SCALE: Record<ExerciseId, Scale> = {
  schulte: { start: 1, lo: 1, hi: 1, up: 0, down: 0 }, // фіксована 5×5, щоб час був порівнюваним
  corsi: { start: 3, lo: 2, hi: 8, up: 0, down: 0 },
  backward: { start: 3, lo: 2, hi: 8, up: 0, down: 0 },
  differences: { start: 1, lo: 1, hi: 5, up: 30, down: 90 },
  search: { start: 2, lo: 1, hi: 5, up: 25, down: 60 },
  arrows: { start: 3, lo: 1, hi: 10, up: 92, down: 78 },
  switch: { start: 3, lo: 1, hi: 10, up: 90, down: 75 },
  compare: { start: 2, lo: 1, hi: 8, up: 28, down: 14 },
  lastn: { start: 2, lo: 1, hi: 6, up: 75, down: 39 },
  series: { start: 1, lo: 1, hi: 5, up: 9, down: 4 },
  matrix: { start: 1, lo: 1, hi: 5, up: 7, down: 3 },
  sprint: { start: 1, lo: 1, hi: 5, up: 22, down: 8 },
};

export const DEFAULT_LEVEL = Object.fromEntries(
  Object.entries(SCALE).map(([id, s]) => [id, s.start]),
) as Record<ExerciseId, number>;

export function nextLevel(id: ExerciseId, last?: LastAttempt): number {
  const s = SCALE[id];
  if (!last) return s.start;
  // починаємо на одну клітинку чи цифру коротше за останній обсяг
  if (id === "corsi" || id === "backward") return clamp(last.score - 1, s.lo, s.hi);
  const lower = s.up < s.down;
  const up = lower ? last.score <= s.up : last.score >= s.up;
  const down = lower ? last.score >= s.down : last.score <= s.down;
  return clamp((last.level ?? s.start) + (up ? 1 : down ? -1 : 0), s.lo, s.hi);
}

/** Де на своїй шкалі ця вправа: 0 — найлегше (або ще не пробували), 1 — найважче. */
export function levelShare(id: ExerciseId, last?: LastAttempt): number {
  const { lo, hi } = SCALE[id];
  if (!last) return 0;
  return hi === lo ? 0.5 : (nextLevel(id, last) - lo) / (hi - lo);
}

export type Level5 = 1 | 2 | 3 | 4 | 5;
export function asLevel5(level: number): Level5 {
  return clamp(Math.round(level), 1, 5) as Level5;
}
