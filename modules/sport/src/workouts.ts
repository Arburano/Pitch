import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  nowMs,
  type PlanDayRow,
  type PlanRow,
  readSettings,
  repos,
  type SetRow,
  type SportCtx,
  timeZoneOf,
  todayOf,
  type WorkoutRow,
} from "./context";
import { SportError } from "./errors";
import { exerciseIndex, requireExercise } from "./exercises";
import {
  historySets,
  latestBodyweightG,
  type SuggestOutput,
  setLike,
  suggestFor,
  workoutSets,
} from "./history";
import { isDate, localDateOf } from "./logic/dates";
import { e1rm } from "./logic/e1rm";
import { detectSetPrs, type PrEvent, type PrHit, prEvents } from "./logic/prs";
import { blockWeek, resolveToday, type StripState } from "./logic/schedule";
import { chronological, isWorkSet, sessionVolume } from "./logic/sets";
import { toGrams } from "./logic/units";
import {
  activePlan,
  dayItems,
  itemView,
  type PlanItemView,
  type PlanView,
  planDays,
  planView,
  requireDay,
  requireItem,
  requirePlan,
} from "./plans";

const idSchema = z.string().min(1).max(64);
const dateSchema = z.string().refine(isDate, "YYYY-MM-DD");

export type WorkoutView = Omit<WorkoutRow, "isDeleted" | "deviceId">;

const workoutView = (w: WorkoutRow): WorkoutView => {
  const { isDeleted: _d, deviceId: _dev, ...rest } = w;
  return rest;
};

export type SetView = Omit<SetRow, "isDeleted" | "deviceId">;
const setView = (s: SetRow): SetView => {
  const { isDeleted: _d, deviceId: _dev, ...rest } = s;
  return rest;
};

export async function requireWorkout(ctx: SportCtx, id: string): Promise<WorkoutRow> {
  const w = await repos(ctx).workouts.get(id);
  if (!w) throw new SportError("not_found", `Workout ${id} not found`);
  return w;
}

/** Активне тренування (найновіше, якщо з двох пристроїв зʼявилось кілька). */
export async function activeWorkout(ctx: SportCtx): Promise<WorkoutRow | null> {
  const rows = await repos(ctx).workouts.list(eq(schema.spWorkout.status, "active"));
  return rows.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0] ?? null;
}

async function workoutOrActive(ctx: SportCtx, id?: string): Promise<WorkoutRow> {
  if (id) return requireWorkout(ctx, id);
  const w = await activeWorkout(ctx);
  if (!w) throw new SportError("conflict", "No active workout");
  return w;
}

export interface WorkoutExercise {
  exerciseKey: string;
  name: string | null;
  nameUk: string | null;
  sets: SetView[];
  workSets: number;
  /** Σ вага × повтори робочих підходів, г·повт. */
  volume: number;
  bestE1rmG: number | null;
}

export interface WorkoutDetail {
  workout: WorkoutView;
  exercises: WorkoutExercise[];
  setCount: number;
  volume: number;
  durationMs: number | null;
  /** Рекорди, встановлені в цьому тренуванні. */
  prs: PrEvent[];
}

export async function workoutDetail(ctx: SportCtx, w: WorkoutRow): Promise<WorkoutDetail> {
  const settings = await readSettings(ctx);
  const sets = await workoutSets(ctx, w.id);
  const names = await exerciseIndex(ctx);
  const keys = [...new Set(sets.map((s) => s.exerciseKey))];
  const exercises: WorkoutExercise[] = keys.map((key) => {
    const list = sets.filter((s) => s.exerciseKey === key);
    let best: number | null = null;
    for (const s of list.filter(isWorkSet)) {
      const v = e1rm((s.loadG ?? 0) + (s.bodyweightG ?? 0), s.reps, s.rir, settings.e1rmFormula);
      if (v !== null && (best === null || v > best)) best = v;
    }
    return {
      exerciseKey: key,
      name: names.get(key)?.name ?? null,
      nameUk: names.get(key)?.nameUk ?? null,
      sets: list.map(setView),
      workSets: list.filter(isWorkSet).length,
      volume: sessionVolume(list.map(setLike)),
      bestE1rmG: best,
    };
  });
  let prs: PrEvent[] = [];
  if (w.status === "done" || w.status === "active") {
    const { sets: hist } = await historySets(ctx, keys);
    const until = w.endedAt ?? Number.POSITIVE_INFINITY;
    const relevant = hist.filter((s) => s.workoutId === w.id || (s.completedAt ?? 0) <= until);
    prs = prEvents(relevant.map(setLike), settings.e1rmFormula).filter((e) => e.workoutId === w.id);
  }
  return {
    workout: workoutView(w),
    exercises,
    setCount: sets.filter(isWorkSet).length,
    volume: sessionVolume(sets.map(setLike)),
    durationMs: w.startedAt !== null && w.endedAt !== null ? w.endedAt - w.startedAt : null,
    prs,
  };
}

// ── workout.today ──

export interface TodayItem extends PlanItemView {
  suggestion: SuggestOutput;
}

export interface TodayResult {
  date: string;
  status: "no_plan" | "train" | "rest" | "done";
  plan: PlanView | null;
  week: { week: number; cycle: number; label: string | null; deload: boolean } | null;
  mode: "weekday" | "rotation" | null;
  day: { id: string; key: string; name: string; nameUk: string | null; items: TodayItem[] } | null;
  next: { dayId: string; date: string | null; name: string; nameUk: string | null } | null;
  missed: { dayId: string; name: string; nameUk: string | null }[];
  strip: { date: string; dayIds: string[]; state: StripState }[];
  active: WorkoutView | null;
  last: WorkoutView | null;
}

async function dayWithSuggestions(
  ctx: SportCtx,
  plan: PlanRow,
  day: PlanDayRow,
  workoutId?: string,
): Promise<TodayResult["day"]> {
  const settings = await readSettings(ctx);
  const names = await exerciseIndex(ctx);
  const items: TodayItem[] = [];
  for (const it of await dayItems(ctx, day.id)) {
    const suggestion = await suggestFor(
      ctx,
      { exerciseKey: it.exerciseKey, planItemId: it.id, ...(workoutId ? { workoutId } : {}) },
      { settings, item: it, plan },
    );
    items.push({ ...itemView(it, names), suggestion });
  }
  return { id: day.id, key: day.key, name: day.name, nameUk: day.nameUk, items };
}

export const workoutToday = defineCommand({
  id: "sport.workout.today",
  summary:
    "What to train today: active plan day by weekday or rotation, block week (incl. deload), exercises with suggested loads, week strip",
  input: z.object({ date: dateSchema.optional(), dayId: idSchema.optional() }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<TodayResult> => {
    const settings = await readSettings(ctx);
    const date = input.date ?? todayOf(ctx);
    const active = await activeWorkout(ctx);
    const done = (await repos(ctx).workouts.list(eq(schema.spWorkout.status, "done"))).sort(
      (a, b) =>
        a.localDate < b.localDate
          ? 1
          : a.localDate > b.localDate
            ? -1
            : (b.startedAt ?? 0) - (a.startedAt ?? 0),
    );
    const last = done.find((w) => w.localDate <= date) ?? null;
    const plan = await activePlan(ctx);
    const base = {
      date,
      active: active ? workoutView(active) : null,
      last: last ? workoutView(last) : null,
    };
    if (!plan) {
      return {
        ...base,
        status: "no_plan",
        plan: null,
        week: null,
        mode: null,
        day: null,
        next: null,
        missed: [],
        strip: [],
      };
    }
    const pv = planView(plan);
    const days = await planDays(ctx, plan.id);
    const history = (await repos(ctx).workouts.list(eq(schema.spWorkout.planId, plan.id))).map(
      (w) => ({
        dayId: w.dayId,
        localDate: w.localDate,
        status: w.status,
      }),
    );
    const t = resolveToday(days, history, date, settings.weekStart);
    const bw = blockWeek(pv.startDate, date, pv.lengthWeeks, pv.weeks, settings.weekStart);
    const byId = new Map(days.map((d) => [d.id, d]));
    const pickId = input.dayId ?? (active?.planId === plan.id ? active.dayId : null) ?? t.dayId;
    const pick = pickId ? byId.get(pickId) : undefined;
    if (input.dayId && !pick)
      throw new SportError("not_found", `Plan day ${input.dayId} not found`);
    const nextDay = t.next ? byId.get(t.next.dayId) : undefined;
    return {
      ...base,
      status: input.dayId || (active && pick) ? "train" : t.status,
      plan: pv,
      week: {
        week: bw.week,
        cycle: bw.cycle,
        label: bw.spec.label ?? null,
        deload: bw.spec.deload === true,
      },
      mode: t.mode,
      day: pick
        ? await dayWithSuggestions(
            ctx,
            plan,
            pick,
            active?.dayId === pick.id ? active.id : undefined,
          )
        : null,
      next:
        t.next && nextDay
          ? { dayId: nextDay.id, date: t.next.date, name: nextDay.name, nameUk: nextDay.nameUk }
          : null,
      missed: t.missed.flatMap((id) => {
        const d = byId.get(id);
        return d ? [{ dayId: d.id, name: d.name, nameUk: d.nameUk }] : [];
      }),
      strip: t.strip,
    };
  },
});

// ── start / finish / abandon / skip / reschedule ──

async function planDayFor(ctx: SportCtx, dayId: string) {
  const day = await requireDay(ctx, dayId);
  return { day, plan: await requirePlan(ctx, day.planId) };
}

export const workoutStart = defineCommand({
  id: "sport.workout.start",
  summary:
    "Start a workout: a plan day (dayId, default today's day of the active plan) or a free one; resumes the active workout if any",
  input: z.object({
    dayId: idSchema.optional(),
    free: z.boolean().default(false),
    title: z.string().trim().min(1).max(80).optional(),
    date: dateSchema.optional().describe("log a past workout on this local date (source manual)"),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const current = await activeWorkout(ctx);
    if (current) return { resumed: true, workout: workoutView(current) };
    const settings = await readSettings(ctx);
    const tz = timeZoneOf(ctx);
    const now = nowMs(ctx);
    const today = localDateOf(now, tz);
    const localDate = input.date ?? today;
    let plan: PlanRow | null = null;
    let day: PlanDayRow | null = null;
    if (input.dayId) ({ plan, day } = await planDayFor(ctx, input.dayId));
    else if (!input.free) {
      const p = await activePlan(ctx);
      if (p) {
        const history = (await repos(ctx).workouts.list(eq(schema.spWorkout.planId, p.id))).map(
          (w) => ({
            dayId: w.dayId,
            localDate: w.localDate,
            status: w.status,
          }),
        );
        const t = resolveToday(await planDays(ctx, p.id), history, localDate, settings.weekStart);
        if (t.dayId) {
          plan = p;
          day = await requireDay(ctx, t.dayId);
        }
      }
    }
    const pv = plan ? planView(plan) : null;
    const week = pv
      ? blockWeek(pv.startDate, localDate, pv.lengthWeeks, pv.weeks, settings.weekStart).week
      : null;
    const workout = await repos(ctx).workouts.insert({
      planId: plan?.id ?? null,
      dayId: day?.id ?? null,
      weekIndex: week,
      title: input.title ?? day?.nameUk ?? day?.name ?? "Вільне тренування",
      localDate,
      timeZone: tz,
      startedAt: now,
      endedAt: null,
      status: "active",
      sessionRpe: null,
      note: null,
      source: localDate === today ? "session" : "manual",
    });
    return { resumed: false, workout: workoutView(workout) };
  },
});

export const workoutGet = defineCommand({
  id: "sport.workout.get",
  summary:
    "Show a workout (default: the active one) with sets per exercise, volume, duration and PRs",
  input: z.object({ id: idSchema.optional() }),
  mutates: false,
  run: async (input, ctx: SportCtx) => workoutDetail(ctx, await workoutOrActive(ctx, input.id)),
});

export const workoutList = defineCommand({
  id: "sport.workout.list",
  summary: "List workouts between local dates (newest first) with set count and volume",
  input: z.object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    status: z.enum(["active", "done", "abandoned", "skipped"]).optional(),
    planId: idSchema.optional(),
    limit: z.number().int().min(1).max(1000).default(50),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const rows = (await repos(ctx).workouts.list())
      .filter(
        (w) =>
          (!input.from || w.localDate >= input.from) &&
          (!input.to || w.localDate <= input.to) &&
          (!input.status || w.status === input.status) &&
          (!input.planId || w.planId === input.planId),
      )
      .sort((a, b) =>
        a.localDate < b.localDate
          ? 1
          : a.localDate > b.localDate
            ? -1
            : (b.startedAt ?? 0) - (a.startedAt ?? 0),
      );
    const page = rows.slice(0, input.limit);
    const sets = page.length
      ? await repos(ctx).sets.list(
          inArray(
            schema.spSet.workoutId,
            page.map((w) => w.id),
          ),
        )
      : [];
    return {
      total: rows.length,
      items: page.map((w) => {
        const own = sets.filter((s) => s.workoutId === w.id);
        return {
          ...workoutView(w),
          setCount: own.filter(isWorkSet).length,
          exerciseCount: new Set(own.map((s) => s.exerciseKey)).size,
          volume: sessionVolume(own.map(setLike)),
          durationMs: w.startedAt !== null && w.endedAt !== null ? w.endedAt - w.startedAt : null,
        };
      }),
    };
  },
});

export const workoutFinish = defineCommand({
  id: "sport.workout.finish",
  summary:
    "Finish the active workout (or by id) with session RPE 1-10 and a note; returns the summary with PRs",
  input: z.object({
    id: idSchema.optional(),
    rpe: z.number().int().min(1).max(10).nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const w = await workoutOrActive(ctx, input.id);
    if (w.status !== "active")
      throw new SportError("conflict", `Workout is ${w.status}, not active`);
    const updated = await repos(ctx).workouts.update(w.id, {
      status: "done",
      endedAt: nowMs(ctx),
      ...(input.rpe !== undefined ? { sessionRpe: input.rpe } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
    });
    return workoutDetail(ctx, updated as WorkoutRow);
  },
});

export const workoutAbandon = defineCommand({
  id: "sport.workout.abandon",
  summary: "Abandon the active workout (or by id): its sets no longer count in history",
  input: z.object({ id: idSchema.optional() }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const w = await workoutOrActive(ctx, input.id);
    if (w.status !== "active")
      throw new SportError("conflict", `Workout is ${w.status}, not active`);
    return workoutView(
      (await repos(ctx).workouts.update(w.id, {
        status: "abandoned",
        endedAt: nowMs(ctx),
      })) as WorkoutRow,
    );
  },
});

export const workoutSkip = defineCommand({
  id: "sport.workout.skip",
  summary: "Mark a plan day as skipped on a date (default: today's day of the active plan, today)",
  input: z.object({
    dayId: idSchema.optional(),
    date: dateSchema.optional(),
    note: z.string().max(500).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const settings = await readSettings(ctx);
    const localDate = input.date ?? todayOf(ctx);
    let plan: PlanRow;
    let day: PlanDayRow;
    if (input.dayId) ({ plan, day } = await planDayFor(ctx, input.dayId));
    else {
      const p = await activePlan(ctx);
      if (!p) throw new SportError("conflict", "No active plan");
      const history = (await repos(ctx).workouts.list(eq(schema.spWorkout.planId, p.id))).map(
        (w) => ({
          dayId: w.dayId,
          localDate: w.localDate,
          status: w.status,
        }),
      );
      const t = resolveToday(await planDays(ctx, p.id), history, localDate, settings.weekStart);
      if (!t.dayId) throw new SportError("conflict", "Nothing planned to skip on this date");
      plan = p;
      day = await requireDay(ctx, t.dayId);
    }
    const pv = planView(plan);
    return workoutView(
      await repos(ctx).workouts.insert({
        planId: plan.id,
        dayId: day.id,
        weekIndex: blockWeek(pv.startDate, localDate, pv.lengthWeeks, pv.weeks, settings.weekStart)
          .week,
        title: day.nameUk ?? day.name,
        localDate,
        timeZone: timeZoneOf(ctx),
        startedAt: null,
        endedAt: null,
        status: "skipped",
        sessionRpe: null,
        note: input.note ?? null,
        source: "manual",
      }),
    );
  },
});

export const workoutReschedule = defineCommand({
  id: "sport.workout.reschedule",
  summary:
    "Move a workout (done, skipped, active) to another local date; the block week is recomputed",
  input: z.object({ id: idSchema, date: dateSchema }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const w = await requireWorkout(ctx, input.id);
    const settings = await readSettings(ctx);
    let weekIndex = w.weekIndex;
    if (w.planId) {
      const p = await repos(ctx).plans.get(w.planId);
      if (p) {
        const pv = planView(p);
        weekIndex = blockWeek(
          pv.startDate,
          input.date,
          pv.lengthWeeks,
          pv.weeks,
          settings.weekStart,
        ).week;
      }
    }
    return workoutView(
      (await repos(ctx).workouts.update(w.id, { localDate: input.date, weekIndex })) as WorkoutRow,
    );
  },
});

// ── Підходи ──

const weightInput = {
  loadG: z.number().int().min(0).max(1_000_000).nullable().optional().describe("load in grams"),
  weight: z
    .number()
    .min(0)
    .max(2000)
    .optional()
    .describe("load in `unit` (default: settings units)"),
  unit: z.enum(["kg", "lb"]).optional(),
};

async function loadFromInput(
  ctx: SportCtx,
  input: { loadG?: number | null; weight?: number; unit?: "kg" | "lb" },
): Promise<number | null | undefined> {
  if (input.loadG !== undefined && input.weight !== undefined) {
    throw new SportError("invalid", "Give loadG or weight, not both");
  }
  if (input.weight !== undefined) {
    return toGrams(input.weight, input.unit ?? (await readSettings(ctx)).units);
  }
  return input.loadG;
}

export interface SetLogResult {
  set: SetView;
  /** Рекорди цього підходу проти всієї попередньої історії вправи. */
  prs: PrHit[];
}

async function prsFor(ctx: SportCtx, set: SetRow): Promise<PrHit[]> {
  const settings = await readSettings(ctx);
  const { sets } = await historySets(ctx, [set.exerciseKey]);
  const at = set.completedAt ?? Number.POSITIVE_INFINITY;
  const previous = chronological(sets.map(setLike)).filter(
    (s) => s.id !== set.id && (s.completedAt ?? 0) <= at,
  );
  return detectSetPrs(previous, setLike(set), settings.e1rmFormula);
}

export const setLog = defineCommand({
  id: "sport.set.log",
  summary:
    "Log a set (default into the active workout): exercise, kind warmup/work/drop/amrap, load (grams or weight+unit), reps or duration, RIR; returns PRs",
  input: z.object({
    workoutId: idSchema.optional(),
    exerciseKey: z.string().trim().min(3).max(200),
    planItemId: idSchema.nullable().optional(),
    kind: z.enum(["warmup", "work", "drop", "amrap"]).default("work"),
    groupLabel: z
      .string()
      .regex(/^[A-Z]$/)
      .nullable()
      .optional(),
    ...weightInput,
    reps: z.number().int().min(0).max(1000).nullable().optional(),
    durationS: z.number().int().min(0).max(86_400).nullable().optional(),
    distanceM: z.number().int().min(0).max(1_000_000).nullable().optional(),
    rir: z.number().int().min(0).max(10).nullable().optional(),
    rpe: z
      .number()
      .min(1)
      .max(10)
      .optional()
      .describe("alternative to rir: stored as RIR = 10 − RPE"),
    bodyweightG: z.number().int().min(0).max(500_000).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<SetLogResult> => {
    const w = await workoutOrActive(ctx, input.workoutId);
    if (w.status !== "active" && w.status !== "done") {
      throw new SportError("conflict", `Cannot log sets into a ${w.status} workout`);
    }
    await requireExercise(ctx, input.exerciseKey);
    const item = input.planItemId ? await requireItem(ctx, input.planItemId) : null;
    if (input.rir != null && input.rpe !== undefined)
      throw new SportError("invalid", "Give rir or rpe, not both");
    const rir =
      input.rpe !== undefined ? Math.max(0, Math.round(10 - input.rpe)) : (input.rir ?? null);
    let bodyweightG = input.bodyweightG;
    if (bodyweightG === undefined && item && itemView(item).load?.kind === "bodyweight") {
      bodyweightG = await latestBodyweightG(ctx);
    }
    const existing = await workoutSets(ctx, w.id);
    const ord = existing.reduce((m, s) => Math.max(m, s.ord + 1), 0);
    const row = await repos(ctx).sets.insert({
      workoutId: w.id,
      exerciseKey: input.exerciseKey,
      planItemId: item?.id ?? null,
      ord,
      kind: input.kind,
      groupLabel: input.groupLabel ?? item?.groupLabel ?? null,
      loadG: (await loadFromInput(ctx, input)) ?? null,
      reps: input.reps ?? null,
      durationS: input.durationS ?? null,
      distanceM: input.distanceM ?? null,
      rir,
      bodyweightG: bodyweightG ?? null,
      completedAt: nowMs(ctx),
    });
    return { set: setView(row), prs: await prsFor(ctx, row) };
  },
});

export const setUpdate = defineCommand({
  id: "sport.set.update",
  summary:
    "Correct a logged set (load, reps, RIR, kind, duration, distance, bodyweight); returns PRs",
  input: z.object({
    id: idSchema,
    exerciseKey: z.string().trim().min(3).max(200).optional(),
    kind: z.enum(["warmup", "work", "drop", "amrap"]).optional(),
    groupLabel: z
      .string()
      .regex(/^[A-Z]$/)
      .nullable()
      .optional(),
    ...weightInput,
    reps: z.number().int().min(0).max(1000).nullable().optional(),
    durationS: z.number().int().min(0).max(86_400).nullable().optional(),
    distanceM: z.number().int().min(0).max(1_000_000).nullable().optional(),
    rir: z.number().int().min(0).max(10).nullable().optional(),
    bodyweightG: z.number().int().min(0).max(500_000).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<SetLogResult> => {
    const set = await repos(ctx).sets.get(input.id);
    if (!set) throw new SportError("not_found", `Set ${input.id} not found`);
    if (input.exerciseKey) await requireExercise(ctx, input.exerciseKey);
    const patch: Partial<SetRow> = {};
    for (const k of [
      "exerciseKey",
      "kind",
      "groupLabel",
      "reps",
      "durationS",
      "distanceM",
      "rir",
      "bodyweightG",
    ] as const) {
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    }
    const load = await loadFromInput(ctx, input);
    if (load !== undefined) patch.loadG = load;
    const row = Object.keys(patch).length
      ? ((await repos(ctx).sets.update(set.id, patch)) as SetRow)
      : set;
    return { set: setView(row), prs: await prsFor(ctx, row) };
  },
});

export const setDelete = defineCommand({
  id: "sport.set.delete",
  summary: "Delete a logged set (soft delete, syncs to other devices)",
  input: z.object({ id: idSchema }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    if (!(await repos(ctx).sets.get(input.id))) {
      throw new SportError("not_found", `Set ${input.id} not found`);
    }
    await repos(ctx).sets.remove(input.id);
    return { deleted: input.id };
  },
});

export const setSuggest = defineCommand({
  id: "sport.set.suggest",
  summary:
    "Suggest load, reps, sets and RIR for an exercise from the progression rule, block week and last session; with plates and warmups",
  input: z.object({
    exerciseKey: z.string().trim().min(3).max(200),
    planItemId: idSchema.optional(),
    workoutId: idSchema.optional(),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => suggestFor(ctx, input),
});
