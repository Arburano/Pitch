import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { SportError } from "./errors";
import { deviceTimeZone, localDateOf } from "./logic/dates";
import type { E1rmFormula } from "./logic/e1rm";
import type { LibraryEntry } from "./logic/library";
import { DEFAULT_BAR_G, DEFAULT_PLATES_G, type Plate } from "./logic/plates";
import type { WeightUnit } from "./logic/units";
import { sportKeys, uuidv5 } from "./uuid";

export interface SportCtx {
  store: LocalStore;
  now(): Date;
  /** IANA-пояс для `local_date`; типово — пояс пристрою (CLI — LIFE_TZ). Тести передають явно. */
  timeZone?: string;
  /** Бібліотека вправ; типово — вбудований `data/exercises.json` + `uk.json`. */
  library?: readonly LibraryEntry[];
}

export type ExerciseRow = Row<typeof schema.spExercise>;
export type PlanRow = Row<typeof schema.spPlan>;
export type PlanDayRow = Row<typeof schema.spPlanDay>;
export type PlanItemRow = Row<typeof schema.spPlanItem>;
export type WorkoutRow = Row<typeof schema.spWorkout>;
export type SetRow = Row<typeof schema.spSet>;
export type BodyMetricRow = Row<typeof schema.spBodyMetric>;

export const repos = (ctx: SportCtx) => ({
  exercises: createRepository(ctx.store, schema.spExercise),
  plans: createRepository(ctx.store, schema.spPlan),
  days: createRepository(ctx.store, schema.spPlanDay),
  items: createRepository(ctx.store, schema.spPlanItem),
  workouts: createRepository(ctx.store, schema.spWorkout),
  sets: createRepository(ctx.store, schema.spSet),
  metrics: createRepository(ctx.store, schema.spBodyMetric),
  settings: createRepository(ctx.store, schema.spSetting),
});

export const timeZoneOf = (ctx: SportCtx) => ctx.timeZone ?? deviceTimeZone();
export const nowMs = (ctx: SportCtx) => ctx.now().getTime();
export const todayOf = (ctx: SportCtx) => localDateOf(nowMs(ctx), timeZoneOf(ctx));

const gramsInt = (max: number) => z.number().int().min(0).max(max);

export const plateSchema = z.object({
  weightG: z.number().int().min(1).max(60_000),
  pairs: z.number().int().min(0).max(30).nullable().optional(),
  enabled: z.boolean().optional(),
});

/** Налаштування Sport: ключ → схема значення (у `sp_setting.value_json` — JSON). */
export const SETTINGS = {
  units: z.enum(["kg", "lb"]),
  e1rmFormula: z.enum(["epley", "brzycki"]),
  /** Вага грифа, г. */
  barG: gramsInt(60_000),
  /** Диски залу (вага одного, пар, чи є в залі). */
  plates: z.array(plateSchema).max(20),
  /** Типовий крок прогресії, г (вправа може мати свій). */
  incrementG: z.number().int().min(1).max(20_000),
  /** Ціль робочих підходів на групу мʼязів за тиждень. */
  targetSets: z
    .object({ min: z.number().int().min(1).max(40), max: z.number().int().min(1).max(60) })
    .refine((t) => t.min <= t.max, "min must not exceed max"),
  /** Підходів на групу за 48 год, з яких мʼяз «відновлюється». */
  recoveryThreshold: z.number().int().min(1).max(30),
  /** Типовий відпочинок, с: базові й ізолюючі вправи. */
  restDefaults: z.object({
    compoundS: z.number().int().min(0).max(900),
    isolationS: z.number().int().min(0).max(900),
  }),
  /** Перший день тижня: 1 — понеділок, 7 — неділя. */
  weekStart: z.union([z.literal(1), z.literal(7)]),
  /** Як показувати зусилля (у БД завжди RIR). */
  effort: z.enum(["rir", "rpe"]),
  /** Автоматична розминка 40/60/80 % для вправ без `warmupSets` у плані. */
  autoWarmup: z.boolean(),
  timerSound: z.boolean(),
  timerVibrate: z.boolean(),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export const SETTING_KEYS = Object.keys(SETTINGS) as [SettingKey, ...SettingKey[]];

export interface SportSettings {
  units: WeightUnit;
  e1rmFormula: E1rmFormula;
  barG: number;
  plates: Plate[];
  incrementG: number;
  targetSets: { min: number; max: number };
  recoveryThreshold: number;
  restDefaults: { compoundS: number; isolationS: number };
  weekStart: 1 | 7;
  effort: "rir" | "rpe";
  autoWarmup: boolean;
  timerSound: boolean;
  timerVibrate: boolean;
}

/** Типові значення; гриф, диски й крок залежать від одиниць (lb — 45 lb гриф, 5 lb крок). */
export function defaultSettings(units: WeightUnit = "kg"): SportSettings {
  return {
    units,
    e1rmFormula: "epley",
    barG: DEFAULT_BAR_G[units],
    plates: DEFAULT_PLATES_G[units].map((weightG) => ({ weightG, pairs: null, enabled: true })),
    incrementG: units === "kg" ? 2_500 : 2_268,
    targetSets: { min: 10, max: 20 },
    recoveryThreshold: 6,
    restDefaults: { compoundS: 150, isolationS: 90 },
    weekStart: 1,
    effort: "rir",
    autoWarmup: false,
    timerSound: true,
    timerVibrate: true,
  };
}

/** Найновіший (за rev) живий рядок кожного ключа — унікальність ключа на читанні (LWW). */
async function latestSettingRows(ctx: SportCtx) {
  const rows = await repos(ctx).settings.list();
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = byKey.get(r.key);
    if (!cur || r.rev > cur.rev) byKey.set(r.key, r);
  }
  return byKey;
}

export async function readSettings(ctx: SportCtx): Promise<SportSettings & { set: string[] }> {
  const parsed: Partial<Record<SettingKey, unknown>> = {};
  for (const [key, row] of await latestSettingRows(ctx)) {
    if (!(key in SETTINGS)) continue;
    try {
      const p = SETTINGS[key as SettingKey].safeParse(JSON.parse(row.valueJson));
      if (p.success) parsed[key as SettingKey] = p.data;
    } catch {
      // Битий JSON з іншого пристрою — лишаємо типове значення.
    }
  }
  const units = (parsed.units as WeightUnit | undefined) ?? "kg";
  const out = { ...defaultSettings(units), ...parsed } as SportSettings;
  return { ...out, set: Object.keys(parsed).sort() };
}

/**
 * Записати налаштування. `seed` — типове значення, яке створює сам застосунок: найменший rev, тож
 * свіжа установка після синхронізації не затирає змінене на іншому пристрої.
 */
export async function writeSetting(
  ctx: SportCtx,
  key: SettingKey,
  value: unknown,
  { seed = false }: { seed?: boolean } = {},
) {
  const parsed = SETTINGS[key].safeParse(value);
  if (!parsed.success) {
    throw new SportError("invalid", `Bad value for ${key}: ${z.prettifyError(parsed.error)}`);
  }
  const json = JSON.stringify(parsed.data);
  const existing = (await latestSettingRows(ctx)).get(key);
  const { settings } = repos(ctx);
  if (existing) await settings.update(existing.id, { valueJson: json });
  else {
    // Детермінований id: той самий ключ на двох пристроях — один рядок після синку (LWW).
    // Рядок із цим id, навіть м'яко видалений, уже є — новий отримує випадковий id.
    const id = await uuidv5(sportKeys.setting(key));
    const taken = await rowExists(ctx, schema.spSetting, id);
    if (seed && !taken) await settings.seed({ id, key, valueJson: json });
    else await settings.insert({ ...(taken ? {} : { id }), key, valueJson: json });
  }
  return parsed.data;
}

/** Типові налаштування, створені до синхронізації й не змінені, — теж із найменшим rev. */
export async function demoteDefaultSettings(ctx: SportCtx): Promise<void> {
  const { settings } = repos(ctx);
  for (const key of SETTING_KEYS) await settings.demoteSeed(await uuidv5(sportKeys.setting(key)));
}

type IdTable =
  | typeof schema.spSetting
  | typeof schema.spExercise
  | typeof schema.spPlan
  | typeof schema.spWorkout;

/** Чи є рядок із цим id, разом із м'яко видаленими (репозиторій їх приховує). */
export async function rowExists(ctx: SportCtx, table: IdTable, id: string): Promise<boolean> {
  const t = table as typeof schema.spSetting;
  const row = await ctx.store.db.select({ id: t.id }).from(t).where(eq(t.id, id)).get();
  return row !== undefined;
}

/** Безпечний JSON.parse колонки: битий рядок → `fallback`. */
export function parseJson<T>(text: string | null | undefined, schemaOf: z.ZodType<T>, fallback: T) {
  if (text === null || text === undefined || text === "") return fallback;
  try {
    const p = schemaOf.safeParse(JSON.parse(text));
    return p.success ? p.data : fallback;
  } catch {
    return fallback;
  }
}
