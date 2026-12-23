import type { ExerciseId } from "./exercises";

/**
 * Адаптивна складність: стартовий рівень наступної спроби — з останньої.
 * Рівень зберігається в training_attempt.level; значення залежить від вправи
 * (Корсі — початкова довжина, «Останні N» — N, решта — 1…3).
 */
export interface LastAttempt {
  score: number;
  level: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const DEFAULT_LEVEL: Record<ExerciseId, number> = {
  schulte: 1,
  differences: 1,
  corsi: 3,
  lastn: 2,
  series: 1,
  matrix: 1,
  sprint: 1,
};

export function nextLevel(id: ExerciseId, last?: LastAttempt): number {
  if (!last) return DEFAULT_LEVEL[id];
  const level = last.level ?? DEFAULT_LEVEL[id];
  const step = (up: boolean, down: boolean, lo: number, hi: number) =>
    clamp(level + (up ? 1 : down ? -1 : 0), lo, hi);
  switch (id) {
    case "schulte":
      return 1; // фіксована 5×5, щоб час був порівнюваним
    case "corsi":
      // починаємо на одну клітинку коротше за останній обсяг
      return clamp(last.score - 1, 2, 8);
    case "lastn":
      return step(last.score >= 75, last.score < 40, 1, 4);
    case "series":
      return step(last.score >= 9, last.score <= 4, 1, 3);
    case "matrix":
      return step(last.score >= 7, last.score <= 3, 1, 3);
    case "sprint":
      return step(last.score >= 22, last.score <= 8, 1, 3);
    case "differences":
      // секунди на 3 раунди: швидко — складніше, повільно — легше
      return step(last.score <= 30, last.score >= 90, 1, 3);
  }
}

export function asLevel3(level: number): 1 | 2 | 3 {
  return clamp(Math.round(level), 1, 3) as 1 | 2 | 3;
}
