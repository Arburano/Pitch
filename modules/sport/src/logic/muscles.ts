// Підходи на мʼяз за період, тепло на карті й стан «відновлюється».
// docs/sport/PLAN.md «Розрахунки»: основний мʼяз — 1 підхід, допоміжний — 0,5;
// рахуються лише робочі підходи (`work`, `amrap`).

import { MUSCLE_GROUPS, type MuscleGroup } from "./library";
import { isWorkSet, type SetLike } from "./sets";

export interface MuscleInfo {
  primary: readonly MuscleGroup[];
  secondary?: readonly MuscleGroup[];
}

export type MuscleLookup = (exerciseKey: string) => MuscleInfo | undefined;

export type MuscleCounts = Record<MuscleGroup, number>;

export const emptyMuscleCounts = (): MuscleCounts =>
  Object.fromEntries(MUSCLE_GROUPS.map((m) => [m, 0])) as MuscleCounts;

/**
 * Підходи на групу. Мʼяз, що є і основним, і допоміжним, рахується один раз як основний.
 * `obliques` у free-exercise-db немає — карта бере тепло з `abs` (див. `muscleHeat`).
 */
export function setsPerMuscle(
  sets: readonly Pick<SetLike, "exerciseKey" | "kind">[],
  lookup: MuscleLookup,
): MuscleCounts {
  const out = emptyMuscleCounts();
  for (const s of sets) {
    if (!isWorkSet(s)) continue;
    const info = lookup(s.exerciseKey);
    if (!info) continue;
    const primary = new Set(info.primary);
    for (const m of primary) out[m] += 1;
    for (const m of new Set(info.secondary ?? [])) if (!primary.has(m)) out[m] += 0.5;
  }
  return out;
}

/** Підходи, завершені в проміжку `[fromMs, toMs)`. */
export function setsInWindow<T extends Pick<SetLike, "completedAt">>(
  sets: readonly T[],
  fromMs: number,
  toMs: number,
): T[] {
  return sets.filter(
    (s) => s.completedAt !== null && s.completedAt >= fromMs && s.completedAt < toMs,
  );
}

export interface TargetSets {
  min: number;
  max: number;
}

/**
 * Рівень тепла 0–4 за підходами за 7 днів і ціллю на тиждень:
 * 0 — нуль; 1 — менше половини мінімуму; 2 — менше мінімуму; 3 — у цілі (до максимуму
 * включно); 4 — понад максимум.
 */
export function heatLevel(sets: number, target: TargetSets): 0 | 1 | 2 | 3 | 4 {
  if (sets <= 0) return 0;
  if (sets < target.min / 2) return 1;
  if (sets < target.min) return 2;
  if (sets <= target.max) return 3;
  return 4;
}

export interface MuscleState {
  muscle: MuscleGroup;
  /** Підходи за останні 7 днів. */
  weekSets: number;
  heat: 0 | 1 | 2 | 3 | 4;
  /** Підходи за останні 48 год. */
  recentSets: number;
  /** ≥ порогу підходів за 48 год — «відновлюється» (штрихування на карті). */
  recovering: boolean;
}

export const RECOVERY_WINDOW_MS = 48 * 3_600_000;
export const WEEK_MS = 7 * 86_400_000;

/**
 * Стан кожної групи на момент `nowMs`: тепло за 7 днів і «відновлюється» за 48 год.
 * `obliques` дзеркалить `abs` (у базі вправ косих окремо немає).
 */
export function muscleHeat(
  sets: readonly Pick<SetLike, "exerciseKey" | "kind" | "completedAt">[],
  lookup: MuscleLookup,
  nowMs: number,
  opts: { target: TargetSets; recoveryThreshold: number },
): MuscleState[] {
  const week = setsPerMuscle(setsInWindow(sets, nowMs - WEEK_MS, nowMs + 1), lookup);
  const recent = setsPerMuscle(setsInWindow(sets, nowMs - RECOVERY_WINDOW_MS, nowMs + 1), lookup);
  week.obliques = Math.max(week.obliques, week.abs);
  recent.obliques = Math.max(recent.obliques, recent.abs);
  return MUSCLE_GROUPS.map((muscle) => ({
    muscle,
    weekSets: week[muscle],
    heat: heatLevel(week[muscle], opts.target),
    recentSets: recent[muscle],
    recovering: recent[muscle] >= opts.recoveryThreshold,
  }));
}
