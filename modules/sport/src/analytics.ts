// Команди аналітики `sport.analytics.*` (S7): Огляд, Вправа, Мʼязи, Рекорди, Регулярність,
// список виконаних вправ. Лише читання й похідні дані: нічого не зберігається, усе
// перераховується з `sp_workout` / `sp_set` (формула e1RM і ціль підходів — з налаштувань).

import { defineCommand } from "@study/commands";
import { z } from "zod";
import {
  nowMs,
  readSettings,
  repos,
  type SetRow,
  type SportCtx,
  type SportSettings,
  todayOf,
  type WorkoutRow,
} from "./context";
import { SportError } from "./errors";
import { type ExerciseView, exerciseIndex } from "./exercises";
import { historySets, setLike, workoutWeek } from "./history";
import {
  ANALYTICS_RANGES,
  type AnalyticsRange,
  bestSet,
  EXERCISE_METRICS,
  type ExerciseMetric,
  groupByWorkout,
  type MetricPoint,
  metricSeries,
  pickStrengthLifts,
  type RepRecord,
  rangeStart,
  repRecords,
  type SetBrief,
  seriesChange,
  strengthSeries,
  TRACKED_MUSCLES,
  volumeLevel,
  weekStarts,
} from "./logic/analytics";
import { bucketWeeks, consistency, type WeekResult } from "./logic/consistency";
import { addDays, weekStartOf } from "./logic/dates";
import { e1rm } from "./logic/e1rm";
import { MUSCLE_GROUPS, type MuscleGroup } from "./logic/library";
import {
  heatLevel,
  type MuscleLookup,
  muscleHeat,
  RECOVERY_WINDOW_MS,
  setsInWindow,
  setsPerMuscle,
  WEEK_MS,
} from "./logic/muscles";
import { PR_KINDS, type PrEvent, type PrKind, prEvents } from "./logic/prs";
import { isWorkSet, type SetLike, sessionVolume } from "./logic/sets";
import { activePlan, planView } from "./plans";

const rangeSchema = z.enum(ANALYTICS_RANGES);
const keySchema = z.string().trim().min(3).max(200);

/** Історія для аналітики: підходи (done/active), тренування, налаштування, назви вправ. */
interface History {
  settings: SportSettings;
  today: string;
  rows: SetRow[];
  sets: SetLike[];
  workouts: Map<string, WorkoutRow>;
  names: Map<string, ExerciseView>;
}

async function loadHistory(ctx: SportCtx, exerciseKeys?: readonly string[]): Promise<History> {
  const settings = await readSettings(ctx);
  const { sets: rows, workouts } = await historySets(ctx, exerciseKeys);
  return {
    settings,
    today: todayOf(ctx),
    rows,
    sets: rows.map(setLike),
    workouts,
    names: await exerciseIndex(ctx),
  };
}

const dateOfWorkout = (h: History) => (id: string) => h.workouts.get(id)?.localDate;

/** Перша дата періоду: для `all` — найраніше тренування (або сьогодні). */
function fromOf(h: History, range: AnalyticsRange): string {
  const start = rangeStart(range, h.today, h.settings.weekStart);
  if (start) return start;
  let first = h.today;
  for (const w of h.workouts.values()) if (w.localDate < first) first = w.localDate;
  return first;
}

const inRange = (date: string | undefined, from: string, to: string) =>
  date !== undefined && date >= from && date <= to;

const lookupOf =
  (names: Map<string, ExerciseView>): MuscleLookup =>
  (key) => {
    const e = names.get(key);
    return e ? { primary: e.primary, secondary: e.secondary } : undefined;
  };

const exerciseBrief = (key: string, names: Map<string, ExerciseView>) => {
  const e = names.get(key);
  return { key, name: e?.name ?? null, nameUk: e?.nameUk ?? null };
};

// ── регулярність ──

export interface ConsistencyDay {
  date: string;
  volume: number;
  level: 0 | 1 | 2 | 3 | 4;
  workoutIds: string[];
}

export interface AnalyticsConsistency {
  from: string;
  to: string;
  weeks: WeekResult[];
  streak: number;
  bestStreak: number;
  doneWeeks: number;
  plannedWeeks: number;
  /** Дні з виконаними тренуваннями (обсяг і крок тепла 0–4 відносно найбільшого дня). */
  days: ConsistencyDay[];
}

/**
 * Тижні з планом: від тижня першого тренування — `daysPerWeek` активного плану (без плану —
 * 1, тобто тиждень виконано, якщо було хоч одне тренування); раніше — нейтральні.
 */
async function plannedPerWeek(ctx: SportCtx, h: History) {
  const plan = await activePlan(ctx);
  const perWeek = plan ? (planView(plan).daysPerWeek ?? 1) : 1;
  let first: string | null = null;
  for (const w of h.workouts.values()) if (!first || w.localDate < first) first = w.localDate;
  const firstWeek = first ? weekStartOf(first, h.settings.weekStart) : null;
  return (ws: string) => (firstWeek && ws >= firstWeek ? perWeek : 0);
}

async function consistencyOf(
  ctx: SportCtx,
  h: History,
  from: string,
): Promise<AnalyticsConsistency> {
  const done = [...h.workouts.values()].filter((w) => w.status === "done");
  const planned = await plannedPerWeek(ctx, h);
  const weekStart = h.settings.weekStart;
  const result = consistency(
    bucketWeeks(
      done.map((w) => w.localDate),
      from,
      h.today,
      planned,
      weekStart,
    ),
    weekStartOf(h.today, weekStart),
  );
  const volumeOf = new Map<string, number>();
  const byWorkout = new Map<string, SetLike[]>();
  for (const s of h.sets) byWorkout.set(s.workoutId, [...(byWorkout.get(s.workoutId) ?? []), s]);
  const days = new Map<string, { volume: number; workoutIds: string[] }>();
  for (const w of done) {
    if (w.localDate < from || w.localDate > h.today) continue;
    const v = sessionVolume(byWorkout.get(w.id) ?? []);
    volumeOf.set(w.id, v);
    const d = days.get(w.localDate) ?? { volume: 0, workoutIds: [] };
    d.volume += v;
    d.workoutIds.push(w.id);
    days.set(w.localDate, d);
  }
  const max = Math.max(0, ...[...days.values()].map((d) => d.volume));
  return {
    from,
    to: h.today,
    ...result,
    days: [...days.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, d]) => ({
        date,
        volume: d.volume,
        // День без обсягу (лише вага тіла / час) — найнижчий крок, а не «не було».
        level: Math.max(1, volumeLevel(d.volume, max)) as ConsistencyDay["level"],
        workoutIds: d.workoutIds,
      })),
  };
}

export const analyticsConsistency = defineCommand({
  id: "sport.analytics.consistency",
  summary:
    "Weekly consistency for the last N weeks: done/missed weeks (≥75% of planned days), streaks, workout days with volume heat 0-4",
  input: z.object({ weeks: z.number().int().min(1).max(260).default(20) }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<AnalyticsConsistency> => {
    const h = await loadHistory(ctx);
    const from = addDays(weekStartOf(h.today, h.settings.weekStart), -7 * (input.weeks - 1));
    return consistencyOf(ctx, h, from);
  },
});

// ── рекорди ──

export interface PrRow extends PrEvent {
  name: string | null;
  nameUk: string | null;
  date: string;
  workoutTitle: string;
  /** Підхід рекорду (для обсягу — null). */
  set: SetBrief | null;
}

const PR_ORDER: readonly PrKind[] = ["e1rm", "load", "reps", "volume"];

/**
 * Рекорди за період (найновіші першими). Один рядок на вправу, тренування й вид (найбільше
 * значення); `all` — «великі» рекорди, як у плитках Тренування: новий e1RM або вага, один
 * рядок на вправу й тренування (e1RM важливіший). Повтори й обсяг — лише окремими фільтрами.
 */
function prRows(h: History, from: string, kind: PrKind | "all"): PrRow[] {
  const events = prEvents(h.sets, h.settings.e1rmFormula).filter((e) =>
    inRange(h.workouts.get(e.workoutId)?.localDate, from, h.today),
  );
  const best = new Map<string, PrEvent>();
  for (const e of events) {
    if (kind === "all" ? e.kind !== "e1rm" && e.kind !== "load" : e.kind !== kind) continue;
    const id =
      kind === "all"
        ? `${e.exerciseKey}|${e.workoutId}`
        : `${e.exerciseKey}|${e.workoutId}|${e.kind}`;
    const cur = best.get(id);
    const better =
      !cur ||
      PR_ORDER.indexOf(e.kind) < PR_ORDER.indexOf(cur.kind) ||
      (e.kind === cur.kind && e.value > cur.value);
    if (better) best.set(id, e);
  }
  const setById = new Map(h.sets.map((s) => [s.id, s]));
  return [...best.values()]
    .map((e) => {
      const w = h.workouts.get(e.workoutId) as WorkoutRow;
      const s = e.setId ? setById.get(e.setId) : undefined;
      return {
        ...e,
        ...exerciseBrief(e.exerciseKey, h.names),
        exerciseKey: e.exerciseKey,
        date: w.localDate,
        workoutTitle: w.title,
        set: s
          ? {
              id: s.id,
              loadG: s.loadG,
              reps: s.reps,
              rir: s.rir ?? null,
              bodyweightG: s.bodyweightG ?? null,
            }
          : null,
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at ?? 0) - (a.at ?? 0)));
}

export const analyticsPrs = defineCommand({
  id: "sport.analytics.prs",
  summary:
    "Personal records in a range (4w|12w|year|all), newest first; kind all (new e1RM or weight, one per exercise and workout) | e1rm | load | reps | volume",
  input: z.object({
    range: rangeSchema.default("12w"),
    kind: z.enum(["all", ...PR_KINDS]).default("all"),
    limit: z.number().int().min(1).max(1000).default(200),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const h = await loadHistory(ctx);
    const from = fromOf(h, input.range);
    const items = prRows(h, from, input.kind);
    return {
      range: input.range,
      from,
      to: h.today,
      kind: input.kind,
      total: items.length,
      items: items.slice(0, input.limit),
    };
  },
});

// ── огляд ──

export interface AnalyticsOverview {
  range: AnalyticsRange;
  from: string;
  to: string;
  /** Виконані тренування в періоді й за весь час (порожній стан — менше 2). */
  workouts: number;
  totalWorkouts: number;
  /** Серія виконаних тижнів (уся історія) і найкраща серія. */
  streak: number;
  bestStreak: number;
  /** Частка виконаних запланованих тренувань у завершених тижнях періоду (0–1); null — плану не було. */
  doneRatio: number | null;
  /** Нові e1RM або вага — по одному на вправу й тренування (як плитки «Рекорди» в Тренуванні). */
  prCount: number;
  strength: {
    lifts: { key: string; name: string | null; nameUk: string | null }[];
    points: { weekStart: string; valueG: number | null }[];
    currentG: number | null;
    changeG: number | null;
  };
  volume: { weekStart: string; volume: number; workouts: number; deload: boolean }[];
}

export const analyticsOverview = defineCommand({
  id: "sport.analytics.overview",
  summary:
    "Analytics overview for a range (4w|12w|year|all): streak, % of planned workouts done, PR count, weekly strength sum e1RM (bench/squat/deadlift-like lifts), weekly volume",
  input: z.object({ range: rangeSchema.default("12w") }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<AnalyticsOverview> => {
    const h = await loadHistory(ctx);
    const ws = h.settings.weekStart;
    const from = fromOf(h, input.range);
    const weeks = weekStarts(from, h.today, ws);
    const allFrom = fromOf(h, "all");
    const cons = await consistencyOf(ctx, h, [allFrom, from].sort()[0] as string);
    const rangeWeeks = cons.weeks.filter(
      (w) => w.weekStart >= weekStartOf(from, ws) && (w.status === "done" || w.status === "missed"),
    );
    const plannedSum = rangeWeeks.reduce((s, w) => s + w.planned, 0);
    const doneSum = rangeWeeks.reduce((s, w) => s + Math.min(w.done, w.planned), 0);

    const done = [...h.workouts.values()].filter(
      (w) => w.status === "done" && inRange(w.localDate, from, h.today),
    );
    const prCount = prRows(h, from, "all").length;

    const counts = new Map<string, number>();
    for (const s of h.sets)
      if (isWorkSet(s)) counts.set(s.exerciseKey, (counts.get(s.exerciseKey) ?? 0) + 1);
    const lifts = pickStrengthLifts(counts);
    const weekOf = (s: SetLike) => {
      const d = h.workouts.get(s.workoutId)?.localDate;
      return d ? weekStartOf(d, ws) : null;
    };
    const points = strengthSeries(h.sets, lifts, weekOf, weeks, h.settings.e1rmFormula);

    const plans = new Map<string, ReturnType<typeof planView>["weeks"]>();
    const planRepo = repos(ctx).plans;
    for (const w of done) {
      if (w.planId && !plans.has(w.planId)) {
        const row = await planRepo.get(w.planId);
        plans.set(w.planId, row ? planView(row).weeks : []);
      }
    }
    const byWorkout = new Map<string, SetLike[]>();
    for (const s of h.sets) byWorkout.set(s.workoutId, [...(byWorkout.get(s.workoutId) ?? []), s]);
    const volume = weeks.map((weekStart) => {
      const list = done.filter((w) => weekStartOf(w.localDate, ws) === weekStart);
      return {
        weekStart,
        volume: list.reduce((s, w) => s + sessionVolume(byWorkout.get(w.id) ?? []), 0),
        workouts: list.length,
        deload: list.some(
          (w) => workoutWeek(w, w.planId ? (plans.get(w.planId) ?? []) : [])?.deload === true,
        ),
      };
    });

    return {
      range: input.range,
      from,
      to: h.today,
      workouts: done.length,
      totalWorkouts: [...h.workouts.values()].filter((w) => w.status === "done").length,
      streak: cons.streak,
      bestStreak: cons.bestStreak,
      doneRatio: plannedSum > 0 ? doneSum / plannedSum : null,
      prCount,
      strength: {
        lifts: lifts.map((k) => exerciseBrief(k, h.names)),
        points,
        currentG: [...points].reverse().find((p) => p.valueG !== null)?.valueG ?? null,
        changeG: seriesChange(points.map((p) => p.valueG)),
      },
      volume,
    };
  },
});

// ── вправи (список) ──

export interface AnalyticsExerciseRow {
  key: string;
  name: string | null;
  nameUk: string | null;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  equipment: string | null;
  source: "library" | "custom" | null;
  /** Тренування з цією вправою в періоді. */
  workouts: number;
  lastDate: string;
  /** Найкращий e1RM за всю історію, г. */
  bestE1rmG: number | null;
  /** e1RM останнього тренування періоду і зміна від першого до останнього, г. */
  e1rmG: number | null;
  changeG: number | null;
}

export const analyticsExercises = defineCommand({
  id: "sport.analytics.exercises",
  summary:
    "Exercises done in a range with workout count, last date and best e1RM and its change (most frequent first)",
  input: z.object({
    range: rangeSchema.default("all"),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const h = await loadHistory(ctx);
    const from = fromOf(h, input.range);
    const rows = new Map<string, { workouts: Set<string>; last: string; best: number | null }>();
    for (const s of h.sets) {
      if (!isWorkSet(s)) continue;
      const date = h.workouts.get(s.workoutId)?.localDate;
      if (!date) continue;
      const r = rows.get(s.exerciseKey) ?? { workouts: new Set(), last: "", best: null };
      const v = e1rm((s.loadG ?? 0) + (s.bodyweightG ?? 0), s.reps, s.rir, h.settings.e1rmFormula);
      if (v !== null && (r.best === null || v > r.best)) r.best = v;
      if (inRange(date, from, h.today)) {
        r.workouts.add(s.workoutId);
        if (date > r.last) r.last = date;
      }
      rows.set(s.exerciseKey, r);
    }
    const dateOf = dateOfWorkout(h);
    const byKey = new Map<string, SetLike[]>();
    for (const s of h.sets) {
      const list = byKey.get(s.exerciseKey);
      if (list) list.push(s);
      else byKey.set(s.exerciseKey, [s]);
    }
    const seriesOf = new Map(
      [...byKey].map(([key, sets]) => [
        key,
        metricSeries(sets, dateOf, "e1rm", [], h.settings.e1rmFormula),
      ]),
    );
    const items: AnalyticsExerciseRow[] = [...rows.entries()]
      .filter(([, r]) => r.workouts.size > 0)
      .map(([key, r]) => {
        const e = h.names.get(key);
        const series = (seriesOf.get(key) ?? []).filter((p) => inRange(p.date, from, h.today));
        return {
          key,
          name: e?.name ?? null,
          nameUk: e?.nameUk ?? null,
          primary: e?.primary ?? [],
          secondary: e?.secondary ?? [],
          equipment: e?.equipment ?? null,
          source: e?.source ?? null,
          workouts: r.workouts.size,
          lastDate: r.last,
          bestE1rmG: r.best,
          e1rmG: series.at(-1)?.value ?? null,
          changeG: seriesChange(series.map((p) => p.value)),
        };
      })
      .sort(
        (a, b) =>
          b.workouts - a.workouts ||
          (a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : a.key < b.key ? -1 : 1),
      );
    return { range: input.range, from, total: items.length, items: items.slice(0, input.limit) };
  },
});

// ── вправа ──

export interface AnalyticsExercise {
  key: string | null;
  exercise: ExerciseView | null;
  range: AnalyticsRange;
  from: string;
  metric: ExerciseMetric;
  /** Чи рахується e1RM хоч для одного підходу (інакше типова метрика — «Найкращий підхід»). */
  e1rmAvailable: boolean;
  /** Тренування з вправою: у періоді й за весь час; перше тренування. */
  workouts: number;
  totalWorkouts: number;
  firstDate: string | null;
  points: MetricPoint[];
  current: number | null;
  change: number | null;
  /** Найкращий підхід за весь час (найбільший e1RM) з датою. */
  bestSet: (SetBrief & { e1rmG: number | null; date: string }) | null;
  /** Найбільша вага за весь час. */
  maxLoad: (SetBrief & { date: string }) | null;
  bestE1rmG: number | null;
  repRecords: RepRecord[];
  /** Робочі підходи на тиждень у періоді. */
  weeklySets: { weekStart: string; sets: number }[];
  /** Останні тренування з вправою (до 5, найновіші першими). */
  recent: {
    workoutId: string;
    date: string;
    title: string;
    sets: (SetBrief & { kind: SetLike["kind"] })[];
  }[];
}

export const analyticsExercise = defineCommand({
  id: "sport.analytics.exercise",
  summary:
    "Progress of one exercise (default: the most frequent in the range): metric e1rm|best|reps|volume per workout with PR markers, best set, max load, rep records 1/3/5/8/10, weekly sets, recent workouts",
  input: z.object({
    key: keySchema.optional(),
    metric: z.enum(EXERCISE_METRICS).optional(),
    range: rangeSchema.default("12w"),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<AnalyticsExercise> => {
    let key = input.key ?? null;
    const all = await loadHistory(ctx, key ? [key] : undefined);
    const from = fromOf(all, input.range);
    if (!key) {
      const freq = new Map<string, Set<string>>();
      for (const s of all.sets) {
        if (!isWorkSet(s)) continue;
        const d = all.workouts.get(s.workoutId)?.localDate;
        const weight = inRange(d, from, all.today) ? 1 : 0;
        const set = freq.get(s.exerciseKey) ?? new Set<string>();
        if (weight) set.add(s.workoutId);
        freq.set(s.exerciseKey, set);
      }
      key =
        [...freq.entries()].sort(
          ([ka, a], [kb, b]) => b.size - a.size || (ka < kb ? -1 : 1),
        )[0]?.[0] ?? null;
    }
    const exercise = key ? (all.names.get(key) ?? null) : null;
    if (key && !exercise && !all.sets.some((s) => s.exerciseKey === key)) {
      throw new SportError("not_found", `Exercise ${key} not found`);
    }
    const formula = all.settings.e1rmFormula;
    const sets = key ? all.sets.filter((s) => s.exerciseKey === key) : [];
    const dateOf = dateOfWorkout(all);
    const e1rmAvailable = sets.some(
      (s) =>
        isWorkSet(s) &&
        e1rm((s.loadG ?? 0) + (s.bodyweightG ?? 0), s.reps, s.rir, formula) !== null,
    );
    const metric: ExerciseMetric =
      input.metric ?? (e1rmAvailable || sets.length === 0 ? "e1rm" : "best");
    const prs = prEvents(sets, formula);
    const points = metricSeries(sets, dateOf, metric, prs, formula).filter((p) =>
      inRange(p.date, from, all.today),
    );
    const groups = groupByWorkout(sets.filter(isWorkSet), dateOf);
    const best = bestSet(sets, formula);
    const heavy = metricSeries(sets, dateOf, "best", [], formula).reduce<MetricPoint | null>(
      (m, p) => (!m || p.value > m.value ? p : m),
      null,
    );
    const ws = all.settings.weekStart;
    const weeklySets = weekStarts(from, all.today, ws).map((weekStart) => ({
      weekStart,
      sets: sets.filter((s) => {
        const d = dateOf(s.workoutId);
        return isWorkSet(s) && d !== undefined && weekStartOf(d, ws) === weekStart;
      }).length,
    }));
    const recent = groupByWorkout(sets, dateOf)
      .reverse()
      .slice(0, 5)
      .map((g) => ({
        workoutId: g.workoutId,
        date: g.date,
        title: all.workouts.get(g.workoutId)?.title ?? "",
        sets: g.sets.map((s) => ({
          id: s.id,
          loadG: s.loadG,
          reps: s.reps,
          rir: s.rir ?? null,
          bodyweightG: s.bodyweightG ?? null,
          kind: s.kind,
        })),
      }));
    return {
      key,
      exercise,
      range: input.range,
      from,
      metric,
      e1rmAvailable,
      workouts: groups.filter((g) => inRange(g.date, from, all.today)).length,
      totalWorkouts: groups.length,
      firstDate: groups[0]?.date ?? null,
      points,
      current: points.at(-1)?.value ?? null,
      change: seriesChange(points.map((p) => p.value)),
      bestSet: best ? { ...best, date: dateOf(best.workoutId) ?? "" } : null,
      maxLoad: heavy?.set ? { ...heavy.set, date: heavy.date } : null,
      bestE1rmG: best?.e1rmG ?? null,
      repRecords: repRecords(sets, dateOf),
      weeklySets,
      recent,
    };
  },
});

// ── мʼязи ──

export const MUSCLE_RANGES = ["week", "recovery", "4w"] as const;
export type MuscleRange = (typeof MUSCLE_RANGES)[number];

export interface MuscleRow {
  muscle: MuscleGroup;
  /** Підходи на тиждень для періоду: 7 днів (`week`), 48 год (`recovery`), середнє за 4 тижні. */
  sets: number;
  /** Крок тепла 0–4 (для `recovery` — частка порогу відновлення). */
  heat: 0 | 1 | 2 | 3 | 4;
  /** Підходи за 7 днів і за 48 год. */
  weekSets: number;
  recentSets: number;
  recovering: boolean;
  /** Нижче мінімуму цілі (лише основні групи, див. TRACKED_MUSCLES). */
  lagging: boolean;
  /** Вправи, що навантажили мʼяз у вікні періоду (основний — 1, допоміжний — 0,5). */
  exercises: { key: string; name: string | null; nameUk: string | null; sets: number }[];
}

export interface AnalyticsMuscles {
  range: MuscleRange;
  target: { min: number; max: number };
  recoveryThreshold: number;
  muscles: MuscleRow[];
  /** Групи, що відстають (найменше підходів першими). */
  lagging: MuscleGroup[];
}

export const analyticsMuscles = defineCommand({
  id: "sport.analytics.muscles",
  summary:
    "Muscle groups: working sets per week (primary 1, secondary 0.5) for week|recovery|4w, heat 0-4 vs target 10-20, recovering flags (≥6 sets in 48 h), lagging groups and exercises per group",
  input: z.object({ range: z.enum(MUSCLE_RANGES).default("week") }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<AnalyticsMuscles> => {
    const h = await loadHistory(ctx);
    const lookup = lookupOf(h.names);
    const now = nowMs(ctx);
    const target = h.settings.targetSets;
    const threshold = h.settings.recoveryThreshold;
    const states = muscleHeat(h.sets, lookup, now, { target, recoveryThreshold: threshold });
    const windowMs =
      input.range === "4w"
        ? 4 * WEEK_MS
        : input.range === "recovery"
          ? RECOVERY_WINDOW_MS
          : WEEK_MS;
    const windowSets = setsInWindow(h.sets, now - windowMs, now + 1);
    const perExercise = new Map<string, ReturnType<typeof setsPerMuscle>>();
    for (const key of new Set(windowSets.map((s) => s.exerciseKey))) {
      perExercise.set(
        key,
        setsPerMuscle(
          windowSets.filter((s) => s.exerciseKey === key),
          lookup,
        ),
      );
    }
    const fourWeeks = input.range === "4w" ? setsPerMuscle(windowSets, lookup) : null;
    if (fourWeeks) fourWeeks.obliques = Math.max(fourWeeks.obliques, fourWeeks.abs);
    const muscles: MuscleRow[] = states.map((st) => {
      const sets =
        input.range === "week"
          ? st.weekSets
          : input.range === "recovery"
            ? st.recentSets
            : Math.round(((fourWeeks as Record<MuscleGroup, number>)[st.muscle] / 4) * 2) / 2;
      const heat =
        input.range === "recovery"
          ? sets <= 0
            ? 0
            : sets < threshold / 2
              ? 1
              : sets < threshold
                ? 2
                : 3
          : heatLevel(sets, target);
      const weekly = input.range === "recovery" ? st.weekSets : sets;
      const src = st.muscle === "obliques" ? "abs" : st.muscle;
      return {
        muscle: st.muscle,
        sets,
        heat,
        weekSets: st.weekSets,
        recentSets: st.recentSets,
        recovering: st.recovering,
        lagging: TRACKED_MUSCLES.includes(st.muscle) && weekly < target.min,
        exercises: [...perExercise.entries()]
          .map(([key, counts]) => ({ ...exerciseBrief(key, h.names), sets: counts[src] }))
          .filter((x) => x.sets > 0)
          .sort((a, b) => b.sets - a.sets),
      };
    });
    return {
      range: input.range,
      target,
      recoveryThreshold: threshold,
      muscles,
      lagging: muscles
        .filter((m) => m.lagging)
        .sort(
          (a, b) =>
            (input.range === "recovery" ? a.weekSets - b.weekSets : a.sets - b.sets) ||
            MUSCLE_GROUPS.indexOf(a.muscle) - MUSCLE_GROUPS.indexOf(b.muscle),
        )
        .map((m) => m.muscle),
    };
  },
});

export const analyticsCommands = [
  analyticsOverview,
  analyticsExercise,
  analyticsExercises,
  analyticsMuscles,
  analyticsPrs,
  analyticsConsistency,
];
