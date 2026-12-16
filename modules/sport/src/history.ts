// Читання історії тренувань і підказка ваги (`sport.set.suggest`, «Сьогодні»).

import { schema } from "@study/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  type PlanItemRow,
  type PlanRow,
  readSettings,
  repos,
  type SetRow,
  type SportCtx,
  type SportSettings,
  todayOf,
  type WorkoutRow,
} from "./context";
import { type ExerciseView, requireExercise } from "./exercises";
import { weekStartOf } from "./logic/dates";
import { e1rm } from "./logic/e1rm";
import { calcPlates, type PlateResult } from "./logic/plates";
import {
  type ItemTarget,
  type Progression,
  type SessionResult,
  type Suggestion,
  suggestNext,
  type WarmupSet,
  type WeekSpec,
  warmupSets,
} from "./logic/progression";
import { blockWeek } from "./logic/schedule";
import { chronological, isWorkSet, type SetLike } from "./logic/sets";
import { fromCentiUnits, roundToStep, toCentiUnits } from "./logic/units";
import { activePlan, itemView, planView, requireDay, requireItem, requirePlan } from "./plans";

/** Тренування, чиї підходи йдуть в історію (рекорди, прогресія, мʼязи). */
export const HISTORY_STATUSES = ["done", "active"] as const;

export function setLike(r: SetRow): SetLike {
  return {
    id: r.id,
    workoutId: r.workoutId,
    exerciseKey: r.exerciseKey,
    kind: r.kind,
    loadG: r.loadG,
    reps: r.reps,
    rir: r.rir,
    bodyweightG: r.bodyweightG,
    completedAt: r.completedAt,
    ord: r.ord,
  };
}

/** Підходи вправ (або всіх вправ) з тренувань `done`/`active`, з їхніми тренуваннями. */
export async function historySets(
  ctx: SportCtx,
  exerciseKeys?: readonly string[],
): Promise<{ sets: SetRow[]; workouts: Map<string, WorkoutRow> }> {
  const workouts = new Map<string, WorkoutRow>();
  for (const w of await repos(ctx).workouts.list(
    inArray(schema.spWorkout.status, [...HISTORY_STATUSES]),
  )) {
    workouts.set(w.id, w);
  }
  if (exerciseKeys && exerciseKeys.length === 0) return { sets: [], workouts };
  const rows = await repos(ctx).sets.list(
    exerciseKeys ? inArray(schema.spSet.exerciseKey, [...exerciseKeys]) : undefined,
  );
  return { sets: rows.filter((s) => workouts.has(s.workoutId)), workouts };
}

/** Підходи тренування за порядком. */
export async function workoutSets(ctx: SportCtx, workoutId: string): Promise<SetRow[]> {
  return chronological(await repos(ctx).sets.list(eq(schema.spSet.workoutId, workoutId)));
}

/** Остання вага тіла (найновіше зважування), г. */
export async function latestBodyweightG(ctx: SportCtx): Promise<number | null> {
  const row = await ctx.store.db
    .select({ v: schema.spBodyMetric.valueInt })
    .from(schema.spBodyMetric)
    .where(and(eq(schema.spBodyMetric.kind, "weight"), eq(schema.spBodyMetric.isDeleted, false)))
    .orderBy(desc(schema.spBodyMetric.measuredAt))
    .get();
  return row?.v ?? null;
}

const weeksCache = (plans: Map<string, PlanRow | null>) => (planId: string | null) =>
  planId ? (plans.get(planId) ? planView(plans.get(planId) as PlanRow).weeks : []) : [];

/** Тиждень плану тренування (для розвантаження й множників). */
export function workoutWeek(w: WorkoutRow, weeks: readonly WeekSpec[]): WeekSpec | null {
  if (!w.weekIndex) return null;
  return weeks.find((x) => x.week === w.weekIndex) ?? null;
}

/** Сесії вправи від найновішої: лише робочі підходи, з позначкою розвантаження й тижнем. */
export async function exerciseSessions(
  ctx: SportCtx,
  exerciseKey: string,
  opts: { excludeWorkoutId?: string; weekStart: 1 | 7 },
): Promise<{ sessions: (SessionResult & { localDate: string })[]; sets: SetRow[] }> {
  const { sets, workouts } = await historySets(ctx, [exerciseKey]);
  const plans = new Map<string, PlanRow | null>();
  for (const w of workouts.values()) {
    if (w.planId && !plans.has(w.planId))
      plans.set(w.planId, (await repos(ctx).plans.get(w.planId)) ?? null);
  }
  const weeksOf = weeksCache(plans);
  const byWorkout = new Map<string, SetRow[]>();
  for (const s of sets) {
    if (s.workoutId === opts.excludeWorkoutId || !isWorkSet(s)) continue;
    byWorkout.set(s.workoutId, [...(byWorkout.get(s.workoutId) ?? []), s]);
  }
  const sessions = [...byWorkout.entries()]
    .map(([workoutId, list]) => {
      const w = workouts.get(workoutId) as WorkoutRow;
      const ordered = chronological(list.map(setLike));
      return {
        workoutId,
        localDate: w.localDate,
        at: w.startedAt ?? ordered[0]?.completedAt ?? 0,
        weekKey: weekStartOf(w.localDate, opts.weekStart),
        deload: workoutWeek(w, weeksOf(w.planId))?.deload === true,
        sets: ordered.map((s) => ({ loadG: s.loadG, reps: s.reps, rir: s.rir ?? null })),
      };
    })
    .sort((a, b) => (a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : b.at - a.at))
    .map(({ at: _at, ...s }) => s);
  return { sessions, sets: sets.filter((s) => s.workoutId !== opts.excludeWorkoutId) };
}

/** Округлення підказки: штанга — найближча нижча вага з дисків; інше — 0,5 кг / 1 lb. */
export function roundingFor(ex: ExerciseView, s: SportSettings) {
  if (ex.equipment === "barbell") {
    return (g: number) => calcPlates(g, s.barG, s.plates, s.units).achievedG;
  }
  if (s.units === "kg") return (g: number) => roundToStep(g, 500);
  return (g: number) => fromCentiUnits(roundToStep(toCentiUnits(g, "lb"), 100), "lb");
}

export interface SuggestOutput extends Suggestion {
  exerciseKey: string;
  planItemId: string | null;
  units: SportSettings["units"];
  restS: number;
  rule: Progression;
  incrementG: number;
  week: WeekSpec | null;
  plates: PlateResult | null;
  warmups: WarmupSet[];
  last: { workoutId: string; localDate: string; sets: SessionResult["sets"] } | null;
  bestE1rmG: number | null;
}

/** Найкращий e1RM з останніх `n` сесій (не розвантажувальних). */
function recentE1rm(sessions: readonly SessionResult[], s: SportSettings, n = 3): number | null {
  let best: number | null = null;
  for (const sess of sessions.filter((x) => !x.deload).slice(0, n)) {
    for (const set of sess.sets) {
      const v = e1rm(set.loadG, set.reps, set.rir, s.e1rmFormula);
      if (v !== null && (best === null || v > best)) best = v;
    }
  }
  return best;
}

export async function suggestFor(
  ctx: SportCtx,
  input: { exerciseKey: string; planItemId?: string | null; workoutId?: string | null },
  pre?: { settings?: SportSettings; item?: PlanItemRow; plan?: PlanRow | null },
): Promise<SuggestOutput> {
  const settings = pre?.settings ?? (await readSettings(ctx));
  const ex = await requireExercise(ctx, input.exerciseKey);
  const item = pre?.item ?? (input.planItemId ? await requireItem(ctx, input.planItemId) : null);
  let plan: PlanRow | null = pre?.plan ?? null;
  if (!plan && item) plan = await requirePlan(ctx, (await requireDay(ctx, item.dayId)).planId);
  const workout = input.workoutId ? await repos(ctx).workouts.get(input.workoutId) : undefined;
  if (!plan && workout?.planId) plan = (await repos(ctx).plans.get(workout.planId)) ?? null;
  if (!plan && !item) plan = await activePlan(ctx);
  const pv = plan ? planView(plan) : null;
  const iv = item ? itemView(item) : null;

  let week: WeekSpec | null = null;
  if (pv) {
    if (workout?.weekIndex) week = pv.weeks.find((w) => w.week === workout.weekIndex) ?? null;
    else if (item || pv.status === "active") {
      const date = workout?.localDate ?? todayOf(ctx);
      week = blockWeek(pv.startDate, date, pv.lengthWeeks, pv.weeks, settings.weekStart).spec;
    }
  }

  const { sessions } = await exerciseSessions(ctx, ex.key, {
    ...(input.workoutId ? { excludeWorkoutId: input.workoutId } : {}),
    weekStart: settings.weekStart,
  });
  const last = sessions.find((s) => !s.deload) ?? sessions[0] ?? null;
  const rule: Progression =
    iv?.progression ??
    (iv ? pv?.progression : null) ??
    (iv ? { type: "double" } : { type: "none" });
  const target: ItemTarget = iv
    ? {
        sets: iv.sets,
        repsMin: iv.repsMin,
        repsMax: iv.repsMax,
        rirMin: iv.rirMin,
        rirMax: iv.rirMax,
      }
    : { sets: Math.max(1, last?.sets.length ?? 3), repsMin: null, repsMax: null };
  const incrementG =
    ("incrementG" in rule ? rule.incrementG : undefined) ?? ex.incrementG ?? settings.incrementG;
  const round = roundingFor(ex, settings);
  const bestE1rmG = recentE1rm(sessions, settings);
  const today = todayOf(ctx);
  const suggestion = suggestNext({
    rule,
    incrementG,
    target,
    sessions,
    week,
    currentWeekKey: weekStartOf(workout?.localDate ?? today, settings.weekStart),
    planLoad: iv?.load ?? null,
    e1rmG: bestE1rmG,
    formula: settings.e1rmFormula,
    round,
  });
  const warmupCount = iv?.warmupSets ?? (settings.autoWarmup && ex.mechanic === "compound" ? 3 : 0);
  return {
    ...suggestion,
    exerciseKey: ex.key,
    planItemId: item?.id ?? null,
    units: settings.units,
    restS:
      iv?.restS ??
      (ex.mechanic === "isolation"
        ? settings.restDefaults.isolationS
        : settings.restDefaults.compoundS),
    rule,
    incrementG,
    week,
    plates:
      ex.equipment === "barbell" && suggestion.loadG !== null
        ? calcPlates(suggestion.loadG, settings.barG, settings.plates, settings.units)
        : null,
    warmups: suggestion.loadG !== null ? warmupSets(suggestion.loadG, warmupCount, round) : [],
    last: last ? { workoutId: last.workoutId, localDate: last.localDate, sets: last.sets } : null,
    bestE1rmG,
  };
}
