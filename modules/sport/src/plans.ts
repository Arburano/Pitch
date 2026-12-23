import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  type PlanDayRow,
  type PlanItemRow,
  type PlanRow,
  parseJson,
  repos,
  type SportCtx,
  todayOf,
} from "./context";
import { SportError } from "./errors";
import { exerciseIndex, requireExercise } from "./exercises";
import { isDate } from "./logic/dates";
import type { PlanLoad, Progression, WeekSpec } from "./logic/progression";
import { planLoadSchema, progressionSchema, weeksSchema } from "./schemas";

export interface PlanItemView {
  id: string;
  dayId: string;
  ord: number;
  exerciseKey: string;
  exerciseName: string | null;
  exerciseNameUk: string | null;
  groupLabel: string | null;
  sets: number;
  repsMin: number | null;
  repsMax: number | null;
  durationMinS: number | null;
  durationMaxS: number | null;
  rirMin: number | null;
  rirMax: number | null;
  restS: number | null;
  warmupSets: number;
  technique: string | null;
  load: PlanLoad | null;
  progression: Progression | null;
  notes: string | null;
}

export interface PlanDayView {
  id: string;
  planId: string;
  key: string;
  name: string;
  nameUk: string | null;
  ord: number;
  weekday: number | null;
  notes: string | null;
  items: PlanItemView[];
}

export interface PlanView {
  id: string;
  name: string;
  nameUk: string | null;
  goal: string | null;
  source: PlanRow["source"];
  status: PlanRow["status"];
  units: PlanRow["units"];
  lengthWeeks: number;
  daysPerWeek: number | null;
  weeks: WeekSpec[];
  progression: Progression | null;
  startDate: string | null;
  notes: string | null;
  schemaVersion: number;
  hasSourceText: boolean;
  updatedAt: number;
  rev: string;
}

export interface PlanDetail extends PlanView {
  days: PlanDayView[];
  sourceText: string | null;
}

export const planView = (p: PlanRow): PlanView => ({
  id: p.id,
  name: p.name,
  nameUk: p.nameUk,
  goal: p.goal,
  source: p.source,
  status: p.status,
  units: p.units,
  lengthWeeks: p.lengthWeeks,
  daysPerWeek: p.daysPerWeek,
  weeks: parseJson(p.weeksJson, weeksSchema, []),
  progression: parseJson<Progression | null>(p.progressionJson, progressionSchema, null),
  startDate: p.startDate,
  notes: p.notes,
  schemaVersion: p.schemaVersion,
  hasSourceText: !!p.sourceText,
  updatedAt: p.updatedAt,
  rev: p.rev,
});

const byOrd = <T extends { ord: number; id: string }>(a: T, b: T) =>
  a.ord - b.ord || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function itemView(
  i: PlanItemRow,
  names?: Map<string, { name: string; nameUk: string | null }>,
): PlanItemView {
  const ex = names?.get(i.exerciseKey);
  return {
    id: i.id,
    dayId: i.dayId,
    ord: i.ord,
    exerciseKey: i.exerciseKey,
    exerciseName: ex?.name ?? null,
    exerciseNameUk: ex?.nameUk ?? null,
    groupLabel: i.groupLabel,
    sets: i.sets,
    repsMin: i.repsMin,
    repsMax: i.repsMax,
    durationMinS: i.durationMinS,
    durationMaxS: i.durationMaxS,
    rirMin: i.rirMin,
    rirMax: i.rirMax,
    restS: i.restS,
    warmupSets: i.warmupSets,
    technique: i.technique,
    load: parseJson<PlanLoad | null>(i.loadJson, planLoadSchema, null),
    progression: parseJson<Progression | null>(i.progressionJson, progressionSchema, null),
    notes: i.notes,
  };
}

export async function requirePlan(ctx: SportCtx, id: string): Promise<PlanRow> {
  const p = await repos(ctx).plans.get(id);
  if (!p) throw new SportError("not_found", `Plan ${id} not found`);
  return p;
}

export async function requireDay(ctx: SportCtx, id: string): Promise<PlanDayRow> {
  const d = await repos(ctx).days.get(id);
  if (!d) throw new SportError("not_found", `Plan day ${id} not found`);
  return d;
}

export async function requireItem(ctx: SportCtx, id: string): Promise<PlanItemRow> {
  const i = await repos(ctx).items.get(id);
  if (!i) throw new SportError("not_found", `Plan item ${id} not found`);
  return i;
}

/** Живі дні плану за порядком. */
export async function planDays(ctx: SportCtx, planId: string): Promise<PlanDayRow[]> {
  return (await repos(ctx).days.list(eq(schema.spPlanDay.planId, planId))).sort(byOrd);
}

/** Живі пункти дня за порядком. */
export async function dayItems(ctx: SportCtx, dayId: string): Promise<PlanItemRow[]> {
  return (await repos(ctx).items.list(eq(schema.spPlanItem.dayId, dayId))).sort(byOrd);
}

export async function planDetail(ctx: SportCtx, plan: PlanRow): Promise<PlanDetail> {
  const days = await planDays(ctx, plan.id);
  const items = days.length
    ? await repos(ctx).items.list(
        inArray(
          schema.spPlanItem.dayId,
          days.map((d) => d.id),
        ),
      )
    : [];
  const names = await exerciseIndex(ctx);
  return {
    ...planView(plan),
    sourceText: plan.sourceText,
    days: days.map((d) => ({
      id: d.id,
      planId: d.planId,
      key: d.key,
      name: d.name,
      nameUk: d.nameUk,
      ord: d.ord,
      weekday: d.weekday,
      notes: d.notes,
      items: items
        .filter((i) => i.dayId === d.id)
        .sort(byOrd)
        .map((i) => itemView(i, names)),
    })),
  };
}

/** Активний план: найновіший `rev` зі статусом `active` (два пристрої — LWW на читанні). */
export async function activePlan(ctx: SportCtx): Promise<PlanRow | null> {
  const rows = await repos(ctx).plans.list(eq(schema.spPlan.status, "active"));
  return rows.sort((a, b) => (a.rev < b.rev ? 1 : a.rev > b.rev ? -1 : 0))[0] ?? null;
}

// ── Створення плану (спільне для імпорту, стартових планів і тестів; S4 — команди) ──

const repsField = z.number().int().min(0).max(100).nullable();
const secsField = z.number().int().min(0).max(36_000).nullable();
const rirField = z.number().int().min(0).max(10).nullable();

export const itemFields = {
  exerciseKey: z.string().trim().min(3).max(200),
  groupLabel: z
    .string()
    .regex(/^[A-Z]$/)
    .nullable(),
  sets: z.number().int().min(1).max(10),
  repsMin: repsField,
  repsMax: repsField,
  durationMinS: secsField,
  durationMaxS: secsField,
  rirMin: rirField,
  rirMax: rirField,
  restS: z.number().int().min(0).max(900).nullable(),
  warmupSets: z.number().int().min(0).max(5),
  technique: z.enum(["normal", "amrap", "dropset", "rest-pause", "myo-reps"]).nullable(),
  load: planLoadSchema.nullable(),
  progression: progressionSchema.nullable(),
  notes: z.string().max(300).nullable(),
};

export const itemDraftSchema = z.object({
  exerciseKey: itemFields.exerciseKey,
  groupLabel: itemFields.groupLabel.default(null),
  sets: itemFields.sets,
  repsMin: repsField.default(null),
  repsMax: repsField.default(null),
  durationMinS: secsField.default(null),
  durationMaxS: secsField.default(null),
  rirMin: rirField.default(null),
  rirMax: rirField.default(null),
  restS: itemFields.restS.default(null),
  warmupSets: itemFields.warmupSets.default(0),
  technique: itemFields.technique.default(null),
  load: itemFields.load.default(null),
  progression: itemFields.progression.default(null),
  notes: itemFields.notes.default(null),
});
export type ItemDraft = z.input<typeof itemDraftSchema>;

export const dayDraftSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,32}$/),
  name: z.string().trim().min(1).max(40),
  nameUk: z.string().trim().max(40).nullable().default(null),
  weekday: z.number().int().min(1).max(7).nullable().default(null),
  notes: z.string().max(500).nullable().default(null),
  items: z.array(itemDraftSchema).max(15).default([]),
});

export const planDraftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  nameUk: z.string().trim().max(80).nullable().default(null),
  goal: z.string().max(40).nullable().default(null),
  source: z.enum(["starter", "llm", "manual", "agent"]).default("manual"),
  units: z.enum(["kg", "lb"]).default("kg"),
  lengthWeeks: z.number().int().min(1).max(16).default(1),
  daysPerWeek: z.number().int().min(1).max(7).nullable().default(null),
  weeks: weeksSchema.default([]),
  progression: progressionSchema.nullable().default(null),
  notes: z.string().max(2000).nullable().default(null),
  schemaVersion: z.number().int().min(1).default(1),
  sourceText: z.string().nullable().default(null),
  days: z.array(dayDraftSchema).min(1).max(7),
});
export type PlanDraft = z.input<typeof planDraftSchema>;

/** Перевірка цілей пункту: діапазони min ≤ max, повтори або тривалість. */
type RangeFields = "repsMin" | "repsMax" | "durationMinS" | "durationMaxS" | "rirMin" | "rirMax";
function checkItem(i: Partial<Record<RangeFields, number | null>>) {
  const pairs: [number | null | undefined, number | null | undefined, string][] = [
    [i.repsMin, i.repsMax, "reps"],
    [i.durationMinS, i.durationMaxS, "duration"],
    [i.rirMin, i.rirMax, "rir"],
  ];
  for (const [lo, hi, name] of pairs) {
    if (lo != null && hi != null && lo > hi) throw new SportError("invalid", `${name}: min > max`);
  }
}

const itemColumns = (i: z.output<typeof itemDraftSchema>) => ({
  exerciseKey: i.exerciseKey,
  groupLabel: i.groupLabel,
  sets: i.sets,
  repsMin: i.repsMin,
  repsMax: i.repsMax,
  durationMinS: i.durationMinS,
  durationMaxS: i.durationMaxS,
  rirMin: i.rirMin,
  rirMax: i.rirMax,
  restS: i.restS,
  warmupSets: i.warmupSets,
  technique: i.technique,
  loadJson: i.load ? JSON.stringify(i.load) : null,
  progressionJson: i.progression ? JSON.stringify(i.progression) : null,
  notes: i.notes,
});

/**
 * Записати план з днями й вправами як чернетку (`draft`). Не команда: її викличуть
 * `sport.plan.import` і `sport.plan.starter.create` (S4) та тести. Вправи мають існувати.
 */
export async function createPlan(ctx: SportCtx, draft: PlanDraft): Promise<PlanDetail> {
  const d = planDraftSchema.parse(draft);
  for (const day of d.days) {
    for (const item of day.items) {
      checkItem(item);
      await requireExercise(ctx, item.exerciseKey);
    }
  }
  const { plans, days, items } = repos(ctx);
  const plan = await plans.insert({
    name: d.name,
    nameUk: d.nameUk,
    goal: d.goal,
    source: d.source,
    status: "draft",
    units: d.units,
    lengthWeeks: d.lengthWeeks,
    daysPerWeek: d.daysPerWeek ?? d.days.length,
    weeksJson: JSON.stringify(d.weeks),
    progressionJson: d.progression ? JSON.stringify(d.progression) : "{}",
    startDate: null,
    notes: d.notes,
    schemaVersion: d.schemaVersion,
    sourceText: d.sourceText,
  });
  for (const [ord, day] of d.days.entries()) {
    const row = await days.insert({
      planId: plan.id,
      key: day.key,
      name: day.name,
      nameUk: day.nameUk,
      ord,
      weekday: day.weekday,
      notes: day.notes,
    });
    for (const [iord, item] of day.items.entries()) {
      await items.insert({ dayId: row.id, ord: iord, ...itemColumns(item) });
    }
  }
  return planDetail(ctx, plan);
}

// ── Команди ──

const idSchema = z.string().min(1).max(64);

/** Ключ нового дня: `day-N` з найменшим вільним N (ключі унікальні в межах плану). */
function freeDayKey(taken: readonly string[]): string {
  const used = new Set(taken);
  for (let n = taken.length + 1; ; n++) {
    const key = `day-${n}`;
    if (!used.has(key)) return key;
  }
}

const dayNameSchema = z.string().trim().min(1).max(40);

export const planCreate = defineCommand({
  id: "sport.plan.create",
  summary:
    "Create an empty draft plan: a name and day names (default one day) to fill with plan.item.add",
  input: z.object({
    name: z.string().trim().min(1).max(80),
    nameUk: z.string().trim().max(80).nullable().default(null),
    goal: z.string().max(40).nullable().default(null),
    units: z.enum(["kg", "lb"]).default("kg"),
    lengthWeeks: z.number().int().min(1).max(16).default(1),
    days: z
      .array(
        z.object({
          name: dayNameSchema,
          nameUk: z.string().trim().max(40).nullable().default(null),
          weekday: z.number().int().min(1).max(7).nullable().default(null),
        }),
      )
      .min(1)
      .max(7)
      .default([{ name: "Day 1", nameUk: "День 1", weekday: null }]),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanDetail> =>
    createPlan(ctx, {
      name: input.name,
      nameUk: input.nameUk,
      goal: input.goal,
      source: "manual",
      units: input.units,
      lengthWeeks: input.lengthWeeks,
      days: input.days.map((d, i) => ({ ...d, key: `day-${i + 1}`, items: [] })),
    }),
});

export const planList = defineCommand({
  id: "sport.plan.list",
  summary: "List training plans (newest first), optionally by status",
  input: z.object({ status: z.enum(["draft", "active", "archived"]).optional() }),
  mutates: false,
  run: async (input, ctx: SportCtx): Promise<PlanView[]> => {
    const rows = await repos(ctx).plans.list(
      input.status ? eq(schema.spPlan.status, input.status) : undefined,
    );
    return rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).map(planView);
  },
});

export const planGet = defineCommand({
  id: "sport.plan.get",
  summary: "Show a plan with its days and exercises",
  input: z.object({ id: idSchema }),
  mutates: false,
  run: async (input, ctx: SportCtx) => planDetail(ctx, await requirePlan(ctx, input.id)),
});

export const planActive = defineCommand({
  id: "sport.plan.active",
  summary: "Show the active plan with its days and exercises (null if none)",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: SportCtx) => {
    const p = await activePlan(ctx);
    return p ? planDetail(ctx, p) : null;
  },
});

export const planActivate = defineCommand({
  id: "sport.plan.activate",
  summary:
    "Make a plan active from startDate (default today); the previous active plan becomes a draft",
  input: z.object({ id: idSchema, startDate: z.string().refine(isDate, "YYYY-MM-DD").optional() }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanView> => {
    const plan = await requirePlan(ctx, input.id);
    const { plans } = repos(ctx);
    for (const p of await plans.list(eq(schema.spPlan.status, "active"))) {
      if (p.id !== plan.id) await plans.update(p.id, { status: "draft" });
    }
    const startDate =
      input.startDate ?? (plan.status === "active" ? plan.startDate : null) ?? todayOf(ctx);
    return planView((await plans.update(plan.id, { status: "active", startDate })) as PlanRow);
  },
});

export const planUpdate = defineCommand({
  id: "sport.plan.update",
  summary:
    "Change plan fields: name, goal, notes, units, block length, weeks (deload), progression, start date",
  input: z.object({
    id: idSchema,
    name: z.string().trim().min(1).max(80).optional(),
    nameUk: z.string().trim().max(80).nullable().optional(),
    goal: z.string().max(40).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    units: z.enum(["kg", "lb"]).optional(),
    lengthWeeks: z.number().int().min(1).max(16).optional(),
    daysPerWeek: z.number().int().min(1).max(7).nullable().optional(),
    weeks: weeksSchema.optional(),
    progression: progressionSchema.nullable().optional(),
    startDate: z.string().refine(isDate, "YYYY-MM-DD").nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanView> => {
    const plan = await requirePlan(ctx, input.id);
    const patch: Partial<PlanRow> = {};
    for (const k of [
      "name",
      "nameUk",
      "goal",
      "notes",
      "units",
      "lengthWeeks",
      "daysPerWeek",
      "startDate",
    ] as const) {
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    }
    if (input.weeks !== undefined) patch.weeksJson = JSON.stringify(input.weeks);
    if (input.progression !== undefined) {
      patch.progressionJson = input.progression ? JSON.stringify(input.progression) : "{}";
    }
    const length = input.lengthWeeks ?? plan.lengthWeeks;
    const weeks = input.weeks ?? planView(plan).weeks;
    if (weeks.some((w) => w.week > length)) {
      throw new SportError("invalid", `weeks: week number exceeds lengthWeeks ${length}`);
    }
    if (!Object.keys(patch).length) return planView(plan);
    return planView((await repos(ctx).plans.update(plan.id, patch)) as PlanRow);
  },
});

export const planArchive = defineCommand({
  id: "sport.plan.archive",
  summary: "Archive a plan (history keeps its workouts); archived: false restores it as a draft",
  input: z.object({ id: idSchema, archived: z.boolean().default(true) }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanView> => {
    const plan = await requirePlan(ctx, input.id);
    const status = input.archived ? "archived" : plan.status === "archived" ? "draft" : plan.status;
    if (status === plan.status) return planView(plan);
    return planView((await repos(ctx).plans.update(plan.id, { status })) as PlanRow);
  },
});

export const planDayUpdate = defineCommand({
  id: "sport.plan.day.update",
  summary: "Change a plan day: name, weekday (1=Mon…7=Sun or null), notes, order",
  input: z.object({
    id: idSchema,
    name: z.string().trim().min(1).max(40).optional(),
    nameUk: z.string().trim().max(40).nullable().optional(),
    weekday: z.number().int().min(1).max(7).nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
    ord: z.number().int().min(0).max(20).optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const day = await requireDay(ctx, input.id);
    const { days } = repos(ctx);
    const patch: Partial<PlanDayRow> = {};
    for (const k of ["name", "nameUk", "weekday", "notes"] as const) {
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    }
    if (Object.keys(patch).length) await days.update(day.id, patch);
    if (input.ord !== undefined && input.ord !== day.ord) {
      const list = (await planDays(ctx, day.planId)).filter((d) => d.id !== day.id);
      list.splice(Math.min(input.ord, list.length), 0, day);
      await renumber(list, (id, ord) => days.update(id, { ord }));
    }
    return (await planDetail(ctx, await requirePlan(ctx, day.planId))).days.find(
      (d) => d.id === day.id,
    );
  },
});

/** `daysPerWeek` стежить за кількістю днів, якщо дорівнював їй (не задавався окремо). */
async function syncDaysPerWeek(ctx: SportCtx, plan: PlanRow, before: number, after: number) {
  if (plan.daysPerWeek === before && before !== after) {
    await repos(ctx).plans.update(plan.id, { daysPerWeek: after });
  }
}

export const planDayAdd = defineCommand({
  id: "sport.plan.day.add",
  summary: "Add an empty day to a plan (at position, default last; at most 7 days)",
  input: z.object({
    planId: idSchema,
    name: dayNameSchema,
    nameUk: z.string().trim().max(40).nullable().default(null),
    weekday: z.number().int().min(1).max(7).nullable().default(null),
    notes: z.string().max(500).nullable().default(null),
    position: z.number().int().min(0).max(20).optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanDayView> => {
    const plan = await requirePlan(ctx, input.planId);
    if (plan.status === "archived") throw new SportError("conflict", "The plan is archived");
    const list = await planDays(ctx, plan.id);
    if (list.length >= 7) throw new SportError("conflict", "A plan holds at most 7 days");
    const { days } = repos(ctx);
    const at = Math.min(input.position ?? list.length, list.length);
    const row = await days.insert({
      planId: plan.id,
      key: freeDayKey(list.map((d) => d.key)),
      name: input.name,
      nameUk: input.nameUk,
      ord: at,
      weekday: input.weekday,
      notes: input.notes,
    });
    list.splice(at, 0, row);
    await renumber(list, (id, ord) => days.update(id, { ord }));
    await syncDaysPerWeek(ctx, plan, list.length - 1, list.length);
    const detail = await planDetail(ctx, await requirePlan(ctx, plan.id));
    return detail.days.find((d) => d.id === row.id) as PlanDayView;
  },
});

export const planDayDelete = defineCommand({
  id: "sport.plan.day.delete",
  summary:
    "Remove a plan day with its exercises (soft delete; past workouts keep their sets). The last day stays",
  input: z.object({ id: idSchema }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const day = await requireDay(ctx, input.id);
    const plan = await requirePlan(ctx, day.planId);
    const list = await planDays(ctx, plan.id);
    if (list.length <= 1) throw new SportError("conflict", "A plan needs at least one day");
    const active = await repos(ctx).workouts.list(eq(schema.spWorkout.status, "active"));
    if (active.some((w) => w.dayId === day.id)) {
      throw new SportError("conflict", "Finish the workout of this day first");
    }
    const { days, items } = repos(ctx);
    for (const i of await dayItems(ctx, day.id)) await items.remove(i.id);
    await days.remove(day.id);
    const left = list.filter((d) => d.id !== day.id);
    await renumber(left, (id, ord) => days.update(id, { ord }));
    await syncDaysPerWeek(ctx, plan, list.length, left.length);
    return { deleted: day.id };
  },
});

/** Перенумерувати `ord` 0…n−1, пишучи лише змінені рядки. */
async function renumber<T extends { id: string; ord: number }>(
  list: readonly T[],
  write: (id: string, ord: number) => Promise<unknown>,
) {
  for (const [ord, row] of list.entries()) if (row.ord !== ord) await write(row.id, ord);
}

export const planItemAdd = defineCommand({
  id: "sport.plan.item.add",
  summary:
    "Add an exercise to a plan day (at position, default last) with sets, reps, RIR, rest, load, progression",
  input: itemDraftSchema.extend({
    dayId: idSchema,
    position: z.number().int().min(0).max(20).optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanItemView> => {
    const day = await requireDay(ctx, input.dayId);
    await requireExercise(ctx, input.exerciseKey);
    const { dayId: _d, position, ...draft } = input;
    checkItem(draft);
    const list = await dayItems(ctx, day.id);
    if (list.length >= 15) throw new SportError("conflict", "A day holds at most 15 exercises");
    const { items } = repos(ctx);
    const at = Math.min(position ?? list.length, list.length);
    const row = await items.insert({ dayId: day.id, ord: at, ...itemColumns(draft) });
    list.splice(at, 0, row);
    await renumber(list, (id, ord) => items.update(id, { ord }));
    return itemView((await items.get(row.id)) as PlanItemRow, await exerciseIndex(ctx));
  },
});

export const planItemUpdate = defineCommand({
  id: "sport.plan.item.update",
  summary:
    "Change a plan exercise: exercise, sets, rep/duration/RIR ranges, rest, warmups, technique, load, progression",
  input: z.object({
    id: idSchema,
    exerciseKey: itemFields.exerciseKey.optional(),
    groupLabel: itemFields.groupLabel.optional(),
    sets: itemFields.sets.optional(),
    repsMin: repsField.optional(),
    repsMax: repsField.optional(),
    durationMinS: secsField.optional(),
    durationMaxS: secsField.optional(),
    rirMin: rirField.optional(),
    rirMax: rirField.optional(),
    restS: itemFields.restS.optional(),
    warmupSets: itemFields.warmupSets.optional(),
    technique: itemFields.technique.optional(),
    load: itemFields.load.optional(),
    progression: itemFields.progression.optional(),
    notes: itemFields.notes.optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanItemView> => {
    const item = await requireItem(ctx, input.id);
    if (input.exerciseKey) await requireExercise(ctx, input.exerciseKey);
    const patch: Partial<PlanItemRow> = {};
    const plain = [
      "exerciseKey",
      "groupLabel",
      "sets",
      "repsMin",
      "repsMax",
      "durationMinS",
      "durationMaxS",
      "rirMin",
      "rirMax",
      "restS",
      "warmupSets",
      "technique",
      "notes",
    ] as const;
    for (const k of plain)
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    if (input.load !== undefined) patch.loadJson = input.load ? JSON.stringify(input.load) : null;
    if (input.progression !== undefined) {
      patch.progressionJson = input.progression ? JSON.stringify(input.progression) : null;
    }
    checkItem({ ...item, ...patch });
    const { items } = repos(ctx);
    const row = Object.keys(patch).length ? await items.update(item.id, patch) : item;
    return itemView(row as PlanItemRow, await exerciseIndex(ctx));
  },
});

export const planItemMove = defineCommand({
  id: "sport.plan.item.move",
  summary:
    "Move a plan exercise to a position (0-based) within its day or into another day of the same plan",
  input: z.object({
    id: idSchema,
    position: z.number().int().min(0).max(20),
    toDayId: idSchema.optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const item = await requireItem(ctx, input.id);
    const from = await requireDay(ctx, item.dayId);
    const to = input.toDayId ? await requireDay(ctx, input.toDayId) : from;
    if (to.planId !== from.planId)
      throw new SportError("invalid", "Items move only within one plan");
    const { items } = repos(ctx);
    const target = (await dayItems(ctx, to.id)).filter((i) => i.id !== item.id);
    if (to.id !== from.id) {
      if (target.length >= 15) throw new SportError("conflict", "A day holds at most 15 exercises");
      await items.update(item.id, { dayId: to.id });
      await renumber(await dayItems(ctx, from.id), (id, ord) => items.update(id, { ord }));
    }
    const moved = { ...item, ord: -1 };
    target.splice(Math.min(input.position, target.length), 0, moved);
    await renumber(target, (id, ord) => items.update(id, { ord }));
    const names = await exerciseIndex(ctx);
    return (await dayItems(ctx, to.id)).map((i) => itemView(i, names));
  },
});

export const planItemDelete = defineCommand({
  id: "sport.plan.item.delete",
  summary: "Remove an exercise from a plan day (soft delete; logged sets stay)",
  input: z.object({ id: idSchema }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const item = await requireItem(ctx, input.id);
    const { items } = repos(ctx);
    await items.remove(item.id);
    await renumber(await dayItems(ctx, item.dayId), (id, ord) => items.update(id, { ord }));
    return { deleted: item.id };
  },
});
