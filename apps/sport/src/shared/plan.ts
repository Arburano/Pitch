// Підсумки дня плану для карток і hero: тривалість, групи суперсетів, мʼязи дня.

import type { ExerciseView, MuscleGroup, PlanItemView } from "@study/sport-module";

/** Новий пункт із бібліотеки: 3 × 8–12, RIR 2, 1:30 (поправити — у шторці вправи). */
export const NEW_ITEM = {
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  rirMin: 2,
  rirMax: 2,
  restS: 90,
} as const;

/** Середній час підходу без відпочинку, с. */
const SET_S = 45;
const WARMUP_S = 90;

/** Оцінка тривалості дня, хв: підходи × (виконання + відпочинок) + розминки; суперсет — коло. */
export function estimateMinutes(
  items: readonly Pick<PlanItemView, "sets" | "restS" | "warmupSets" | "groupLabel">[],
  defaultRestS = 120,
): number {
  let s = 0;
  for (const it of items) {
    const rest = it.restS ?? defaultRestS;
    s += it.sets * (SET_S + rest) + it.warmupSets * WARMUP_S;
  }
  return Math.max(5, Math.round(s / 60));
}

export interface ItemGroup<T> {
  label: string | null;
  items: T[];
}

/** Сусідні пункти з однаковим `groupLabel` — одна група (суперсет). */
export function groupItems<T extends { groupLabel: string | null }>(
  items: readonly T[],
): ItemGroup<T>[] {
  const out: ItemGroup<T>[] = [];
  for (const it of items) {
    const prev = out.at(-1);
    if (it.groupLabel && prev?.label === it.groupLabel) prev.items.push(it);
    else out.push({ label: it.groupLabel, items: [it] });
  }
  return out;
}

/** Основні мʼязи дня за частотою (основний — 1, допоміжний — 0,5 на підхід). */
export function dayMuscles(
  items: readonly Pick<PlanItemView, "exerciseKey" | "sets">[],
  exercises: ReadonlyMap<string, Pick<ExerciseView, "primary" | "secondary">>,
): {
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  ranked: MuscleGroup[];
  sets: Map<MuscleGroup, number>;
} {
  const score = new Map<MuscleGroup, number>();
  const primary = new Set<MuscleGroup>();
  const secondary = new Set<MuscleGroup>();
  for (const it of items) {
    const ex = exercises.get(it.exerciseKey);
    if (!ex) continue;
    for (const m of ex.primary) {
      primary.add(m);
      score.set(m, (score.get(m) ?? 0) + it.sets);
    }
    for (const m of ex.secondary) {
      secondary.add(m);
      score.set(m, (score.get(m) ?? 0) + it.sets / 2);
    }
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
  return {
    primary: [...primary],
    secondary: [...secondary].filter((m) => !primary.has(m)),
    ranked,
    sets: score,
  };
}
