// Чиста логіка аналітики (S7): періоди, ряди метрик вправи, рекорди за повторами, сума
// e1RM основних вправ, кроки тепла днів. Будує на `e1rm`, `prs`, `sets`, `dates` (S3); БД — у
// `src/analytics.ts`.

import { addDays, weekStartOf } from "./dates";
import { type E1rmFormula, e1rm } from "./e1rm";
import type { MuscleGroup } from "./library";
import type { PrEvent, PrKind } from "./prs";
import { chronological, effectiveLoadG, isWorkSet, type SetLike, sessionVolume } from "./sets";

export const ANALYTICS_RANGES = ["4w", "12w", "year", "all"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

/** Скільки календарних тижнів (разом із поточним) у періоді. */
export const RANGE_WEEKS: Record<Exclude<AnalyticsRange, "all">, number> = {
  "4w": 4,
  "12w": 12,
  year: 52,
};

/** Перший день періоду — початок тижня (N − 1) тижнів тому; `all` — null (уся історія). */
export function rangeStart(
  range: AnalyticsRange,
  today: string,
  weekStart: 1 | 7 = 1,
): string | null {
  if (range === "all") return null;
  return addDays(weekStartOf(today, weekStart), -7 * (RANGE_WEEKS[range] - 1));
}

/** Початки тижнів від тижня `from` до тижня `to` включно. */
export function weekStarts(from: string, to: string, weekStart: 1 | 7 = 1): string[] {
  const out: string[] = [];
  const last = weekStartOf(to, weekStart);
  for (let ws = weekStartOf(from, weekStart); ws <= last; ws = addDays(ws, 7)) out.push(ws);
  return out;
}

export const EXERCISE_METRICS = ["e1rm", "best", "reps", "volume"] as const;
export type ExerciseMetric = (typeof EXERCISE_METRICS)[number];

/** Вид рекорду, що позначається крапкою на графіку метрики. */
export const METRIC_PR_KIND: Record<ExerciseMetric, PrKind> = {
  e1rm: "e1rm",
  best: "load",
  reps: "reps",
  volume: "volume",
};

export interface SetBrief {
  id: string;
  loadG: number | null;
  reps: number | null;
  rir: number | null;
  bodyweightG: number | null;
}

const brief = (s: SetLike): SetBrief => ({
  id: s.id,
  loadG: s.loadG,
  reps: s.reps,
  rir: s.rir ?? null,
  bodyweightG: s.bodyweightG ?? null,
});

/** Підхід, що рахується в метрики: робочий, з повторами й вагою. */
const counted = (s: SetLike) => isWorkSet(s) && (s.reps ?? 0) > 0 && effectiveLoadG(s) !== null;

const loadOf = (s: SetLike) => effectiveLoadG(s) ?? 0;

/**
 * Значення метрики за одне тренування (підходи однієї вправи):
 * - `e1rm` — найкращий e1RM (null, якщо всі підходи понад 12 ефективних повторів);
 * - `best` — найбільша ефективна вага (при рівній — більше повторів);
 * - `reps` — найбільше повторів (при рівних — більша вага);
 * - `volume` — Σ вага × повтори робочих підходів.
 */
export function sessionMetric(
  sets: readonly SetLike[],
  metric: ExerciseMetric,
  formula: E1rmFormula = "epley",
): { value: number; set: SetBrief | null } | null {
  const work = chronological(sets).filter(counted);
  if (work.length === 0) return null;
  if (metric === "volume") {
    const v = sessionVolume(work);
    return v > 0 ? { value: v, set: null } : null;
  }
  let best: { value: number; tie: number; set: SetLike } | null = null;
  for (const s of work) {
    const reps = s.reps as number;
    const load = loadOf(s);
    const value =
      metric === "e1rm" ? e1rm(load, reps, s.rir, formula) : metric === "best" ? load : reps;
    if (value === null) continue;
    const tie = metric === "best" ? reps : load;
    if (!best || value > best.value || (value === best.value && tie > best.tie)) {
      best = { value, tie, set: s };
    }
  }
  return best ? { value: best.value, set: brief(best.set) } : null;
}

export interface MetricPoint {
  workoutId: string;
  date: string;
  value: number;
  set: SetBrief | null;
  /** У цьому тренуванні встановлено рекорд виду `METRIC_PR_KIND[metric]`. */
  pr: boolean;
}

/** Підходи однієї вправи по тренуваннях, у порядку дати й часу першого підходу. */
export function groupByWorkout(
  sets: readonly SetLike[],
  dateOf: (workoutId: string) => string | undefined,
): { workoutId: string; date: string; sets: SetLike[] }[] {
  const groups = new Map<string, { workoutId: string; date: string; sets: SetLike[] }>();
  for (const s of chronological(sets)) {
    const date = dateOf(s.workoutId);
    if (!date) continue;
    const g = groups.get(s.workoutId) ?? { workoutId: s.workoutId, date, sets: [] };
    g.sets.push(s);
    groups.set(s.workoutId, g);
  }
  const first = (g: { sets: SetLike[] }) => g.sets[0]?.completedAt ?? 0;
  return [...groups.values()].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : first(a) - first(b),
  );
}

/** Ряд метрики по тренуваннях (хронологічно) з позначками рекордів. */
export function metricSeries(
  sets: readonly SetLike[],
  dateOf: (workoutId: string) => string | undefined,
  metric: ExerciseMetric,
  prs: readonly Pick<PrEvent, "kind" | "workoutId">[],
  formula: E1rmFormula = "epley",
): MetricPoint[] {
  const kind = METRIC_PR_KIND[metric];
  const prWorkouts = new Set(prs.filter((p) => p.kind === kind).map((p) => p.workoutId));
  const out: MetricPoint[] = [];
  for (const g of groupByWorkout(sets, dateOf)) {
    const m = sessionMetric(g.sets, metric, formula);
    if (!m) continue;
    out.push({ workoutId: g.workoutId, date: g.date, ...m, pr: prWorkouts.has(g.workoutId) });
  }
  return out;
}

/** Повтори таблиці «Рекорди за повторами». */
export const REP_TARGETS = [1, 3, 5, 8, 10] as const;

export interface RepRecord {
  reps: number;
  /** Найбільша ефективна вага, з якою зроблено не менше `reps` повторів; null — не було. */
  loadG: number | null;
  /** Фактичні повтори того підходу. */
  setReps: number | null;
  date: string | null;
  workoutId: string | null;
}

/** «Рекорди за повторами»: для 1/3/5/8/10 — найважчий підхід з не меншою кількістю повторів. */
export function repRecords(
  sets: readonly SetLike[],
  dateOf: (workoutId: string) => string | undefined,
): RepRecord[] {
  const work = chronological(sets).filter(counted);
  return REP_TARGETS.map((reps) => {
    let best: SetLike | null = null;
    for (const s of work) {
      if ((s.reps as number) < reps || !dateOf(s.workoutId)) continue;
      if (!best || loadOf(s) > loadOf(best)) best = s;
    }
    return {
      reps,
      loadG: best ? loadOf(best) : null,
      setReps: best?.reps ?? null,
      date: best ? (dateOf(best.workoutId) ?? null) : null,
      workoutId: best?.workoutId ?? null,
    };
  });
}

/** Найкращий підхід (найбільший e1RM; якщо e1RM ніде не рахується — найважчий). */
export function bestSet(
  sets: readonly SetLike[],
  formula: E1rmFormula = "epley",
): (SetBrief & { workoutId: string; e1rmG: number | null }) | null {
  const byE1rm = sessionMetric(sets, "e1rm", formula);
  const pick = byE1rm ?? sessionMetric(sets, "best", formula);
  if (!pick?.set) return null;
  const id = pick.set.id;
  const s = sets.find((x) => x.id === id) as SetLike;
  return { ...pick.set, workoutId: s.workoutId, e1rmG: byE1rm ? byE1rm.value : null };
}

/**
 * Сума e1RM основних вправ по тижнях. Значення вправи на тиждень — найкращий e1RM за
 * `window` тижнів до нього включно (розвантажувальний чи легкий тиждень не дає провалу);
 * без тренувань у вікні — останнє відоме значення (з усієї історії, не лише періоду).
 * null — поки не всі вправи мають значення.
 */
export function strengthSeries(
  sets: readonly SetLike[],
  keys: readonly string[],
  weekOf: (s: SetLike) => string | null,
  weeks: readonly string[],
  formula: E1rmFormula = "epley",
  window = 4,
): { weekStart: string; valueG: number | null }[] {
  if (keys.length === 0) return weeks.map((weekStart) => ({ weekStart, valueG: null }));
  const best = new Map<string, Map<string, number>>();
  for (const s of sets) {
    if (!keys.includes(s.exerciseKey) || !counted(s)) continue;
    const ws = weekOf(s);
    const v = e1rm(loadOf(s), s.reps, s.rir, formula);
    if (!ws || v === null) continue;
    const perWeek = best.get(s.exerciseKey) ?? new Map<string, number>();
    perWeek.set(ws, Math.max(perWeek.get(ws) ?? 0, v));
    best.set(s.exerciseKey, perWeek);
  }
  const allWeeks = new Set<string>(weeks);
  for (const perWeek of best.values()) for (const ws of perWeek.keys()) allWeeks.add(ws);
  const carry = new Map<string, number>();
  const sums = new Map<string, number | null>();
  for (const ws of [...allWeeks].sort()) {
    const from = addDays(ws, -7 * (window - 1));
    for (const k of keys) {
      let v: number | undefined;
      for (const [w, x] of best.get(k) ?? []) {
        if (w >= from && w <= ws && (v === undefined || x > v)) v = x;
      }
      if (v !== undefined) carry.set(k, v);
    }
    sums.set(
      ws,
      keys.every((k) => carry.has(k))
        ? keys.reduce((sum, k) => sum + (carry.get(k) as number), 0)
        : null,
    );
  }
  return weeks.map((weekStart) => ({ weekStart, valueG: sums.get(weekStart) ?? null }));
}

/**
 * Основні вправи для «Сила · сума e1RM»: жим, присід, тяга. З кожної групи береться
 * вправа з найбільшою кількістю робочих підходів в історії; група без історії пропускається.
 */
export const STRENGTH_LIFTS: readonly (readonly string[])[] = [
  [
    "fedb:Barbell_Bench_Press_-_Medium_Grip",
    "fedb:Barbell_Incline_Bench_Press_-_Medium_Grip",
    "fedb:Dumbbell_Bench_Press",
    "fedb:Incline_Dumbbell_Press",
    "fedb:Standing_Military_Press",
  ],
  ["fedb:Barbell_Squat", "fedb:Front_Barbell_Squat", "fedb:Leg_Press"],
  [
    "fedb:Barbell_Deadlift",
    "fedb:Sumo_Deadlift",
    "fedb:Romanian_Deadlift",
    "fedb:Bent_Over_Barbell_Row",
  ],
];

export function pickStrengthLifts(
  workSetCounts: ReadonlyMap<string, number>,
  groups: readonly (readonly string[])[] = STRENGTH_LIFTS,
): string[] {
  const out: string[] = [];
  for (const group of groups) {
    let pick: string | null = null;
    for (const key of group) {
      const n = workSetCounts.get(key) ?? 0;
      if (n > 0 && (pick === null || n > (workSetCounts.get(pick) ?? 0))) pick = key;
    }
    if (pick) out.push(pick);
  }
  return out;
}

/** Крок тепла дня 0–4 за обсягом відносно найбільшого дня (теплова карта регулярності). */
export function volumeLevel(volume: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (volume <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((volume / max) * 4))) as 1 | 2 | 3 | 4;
}

/** Групи, які оцінюються як «відстають» (дрібні й дзеркальні — ні). */
export const TRACKED_MUSCLES: readonly MuscleGroup[] = [
  "chest",
  "lats",
  "delts",
  "biceps",
  "triceps",
  "abs",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
];

/** Зміна від першого до останнього значення ряду; null — менше двох точок. */
export function seriesChange(values: readonly (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v !== null);
  if (xs.length < 2) return null;
  return (xs[xs.length - 1] as number) - (xs[0] as number);
}
