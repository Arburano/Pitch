// Рекорди (PR) по вправі: e1RM, максимальна вага, повтори з вагою, обсяг за тренування.
// Розминки й дроп-сети не рахуються. Перший підхід вправи — точка відліку, не рекорд
// (інакше кожна нова вправа давала б банер «Новий рекорд»).

import { type E1rmFormula, e1rm } from "./e1rm";
import { chronological, effectiveLoadG, isWorkSet, type SetLike, sessionVolume } from "./sets";

export type PrKind = "e1rm" | "load" | "reps" | "volume";
export const PR_KINDS: readonly PrKind[] = ["e1rm", "load", "reps", "volume"];

export interface PrHit {
  kind: PrKind;
  /** e1rm / load — г; reps — повтори; volume — г·повт. */
  value: number;
  /** Попередній найкращий результат того самого виду. */
  previous: number;
  /** Для `reps` — вага, з якою встановлено рекорд, г. */
  loadG?: number;
}

export interface PrEvent extends PrHit {
  exerciseKey: string;
  workoutId: string;
  /** null — рекорд обсягу (усе тренування). */
  setId: string | null;
  at: number | null;
}

const counts = (s: SetLike) => isWorkSet(s) && (s.reps ?? 0) > 0 && effectiveLoadG(s) !== null;

/**
 * Рекорди одного підходу проти попередніх підходів тієї самої вправи (будь-якого порядку;
 * сюди ж входять раніші підходи поточного тренування).
 * - `e1rm` — e1RM більший за всі попередні (лише `reps + RIR ≤ 12`);
 * - `load` — ефективна вага більша за всі попередні;
 * - `reps` — повторів більше, ніж будь-коли з такою самою чи більшою вагою.
 */
export function detectSetPrs(
  previous: readonly SetLike[],
  set: SetLike,
  formula: E1rmFormula = "epley",
): PrHit[] {
  if (!counts(set)) return [];
  const prev = previous.filter((p) => p.id !== set.id && p.exerciseKey === set.exerciseKey);
  const base = prev.filter(counts);
  if (base.length === 0) return [];
  const load = effectiveLoadG(set) as number;
  const reps = set.reps as number;
  const hits: PrHit[] = [];

  const est = e1rm(load, reps, set.rir, formula);
  let bestE1rm: number | null = null;
  for (const p of base) {
    const v = e1rm(effectiveLoadG(p), p.reps, p.rir, formula);
    if (v !== null && (bestE1rm === null || v > bestE1rm)) bestE1rm = v;
  }
  if (est !== null && bestE1rm !== null && est > bestE1rm) {
    hits.push({ kind: "e1rm", value: est, previous: bestE1rm });
  }

  const bestLoad = Math.max(...base.map((p) => effectiveLoadG(p) as number));
  if (load > bestLoad) hits.push({ kind: "load", value: load, previous: bestLoad });

  const heavier = base.filter((p) => (effectiveLoadG(p) as number) >= load);
  if (heavier.length > 0) {
    const bestReps = Math.max(...heavier.map((p) => p.reps as number));
    if (reps > bestReps) hits.push({ kind: "reps", value: reps, previous: bestReps, loadG: load });
  }
  return hits;
}

/**
 * Рекорд обсягу за тренування: обсяг вправи в `workoutId` більший за обсяг цієї вправи
 * в кожному попередньому тренуванні. null — не рекорд або немає попередніх тренувань.
 */
export function detectVolumePr(
  previous: readonly SetLike[],
  current: readonly SetLike[],
): PrHit | null {
  const value = sessionVolume(current);
  if (value <= 0) return null;
  const byWorkout = new Map<string, SetLike[]>();
  for (const s of previous) {
    const list = byWorkout.get(s.workoutId) ?? [];
    list.push(s);
    byWorkout.set(s.workoutId, list);
  }
  let best: number | null = null;
  for (const sets of byWorkout.values()) {
    const v = sessionVolume(sets);
    if (v > 0 && (best === null || v > best)) best = v;
  }
  return best !== null && value > best ? { kind: "volume", value, previous: best } : null;
}

/**
 * Усі рекорди в хронологічному порядку (для стрічки «Рекорди» й позначок у тренуванні).
 * Рекорд обсягу датується останнім підходом вправи в тренуванні; підходи групуються
 * за тренуванням у хронологічному порядку.
 */
export function prEvents(sets: readonly SetLike[], formula: E1rmFormula = "epley"): PrEvent[] {
  const events: PrEvent[] = [];
  const byExercise = new Map<string, SetLike[]>();
  for (const s of chronological(sets)) {
    const list = byExercise.get(s.exerciseKey) ?? [];
    list.push(s);
    byExercise.set(s.exerciseKey, list);
  }
  for (const [exerciseKey, list] of byExercise) {
    const seen: SetLike[] = [];
    const workoutsDone: SetLike[] = [];
    let i = 0;
    while (i < list.length) {
      const workoutId = (list[i] as SetLike).workoutId;
      const group: SetLike[] = [];
      while (i < list.length && (list[i] as SetLike).workoutId === workoutId) {
        group.push(list[i] as SetLike);
        i++;
      }
      for (const s of group) {
        for (const hit of detectSetPrs(seen, s, formula)) {
          events.push({ ...hit, exerciseKey, workoutId, setId: s.id, at: s.completedAt });
        }
        seen.push(s);
      }
      const vol = detectVolumePr(workoutsDone, group);
      if (vol) {
        const last = group[group.length - 1] as SetLike;
        events.push({ ...vol, exerciseKey, workoutId, setId: null, at: last.completedAt });
      }
      workoutsDone.push(...group);
    }
  }
  return events.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

export interface ExerciseBests {
  exerciseKey: string;
  e1rmG: number | null;
  e1rmSetId: string | null;
  maxLoadG: number | null;
  maxLoadSetId: string | null;
  /** Найбільше повторів у робочому підході (з будь-якою вагою). */
  maxReps: number | null;
  bestVolume: number | null;
  bestVolumeWorkoutId: string | null;
}

/** Найкращі результати кожної вправи (робочі підходи). */
export function exerciseBests(
  sets: readonly SetLike[],
  formula: E1rmFormula = "epley",
): Map<string, ExerciseBests> {
  const out = new Map<string, ExerciseBests>();
  const volumes = new Map<string, Map<string, SetLike[]>>();
  for (const s of chronological(sets)) {
    if (!counts(s)) continue;
    let b = out.get(s.exerciseKey);
    if (!b) {
      b = {
        exerciseKey: s.exerciseKey,
        e1rmG: null,
        e1rmSetId: null,
        maxLoadG: null,
        maxLoadSetId: null,
        maxReps: null,
        bestVolume: null,
        bestVolumeWorkoutId: null,
      };
      out.set(s.exerciseKey, b);
    }
    const load = effectiveLoadG(s) as number;
    const est = e1rm(load, s.reps, s.rir, formula);
    if (est !== null && (b.e1rmG === null || est > b.e1rmG)) {
      b.e1rmG = est;
      b.e1rmSetId = s.id;
    }
    if (b.maxLoadG === null || load > b.maxLoadG) {
      b.maxLoadG = load;
      b.maxLoadSetId = s.id;
    }
    if (b.maxReps === null || (s.reps as number) > b.maxReps) b.maxReps = s.reps;
    const perWorkout = volumes.get(s.exerciseKey) ?? new Map<string, SetLike[]>();
    perWorkout.set(s.workoutId, [...(perWorkout.get(s.workoutId) ?? []), s]);
    volumes.set(s.exerciseKey, perWorkout);
  }
  for (const [key, perWorkout] of volumes) {
    const b = out.get(key) as ExerciseBests;
    for (const [workoutId, list] of perWorkout) {
      const v = sessionVolume(list);
      if (b.bestVolume === null || v > b.bestVolume) {
        b.bestVolume = v;
        b.bestVolumeWorkoutId = workoutId;
      }
    }
  }
  return out;
}
