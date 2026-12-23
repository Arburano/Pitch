// Формат плану lifeos.sport-plan v1: zod-дзеркало docs/sport/sport-plan.schema.json.
// Числа ваг — в одиницях плану (kg/lb), а не грамах; у збережений формат (`schemas.ts`)
// план переводить `planToDraft`. Тест `planFormat.test.ts` звіряє схему з JSON Schema.

import { z } from "zod";

export const PLAN_FORMAT = "lifeos.sport-plan";
export const PLAN_FORMAT_VERSION = 1;

export const PLAN_GOALS = ["strength", "hypertrophy", "general", "endurance"] as const;
export type PlanGoal = (typeof PLAN_GOALS)[number];

export const TECHNIQUES = ["normal", "amrap", "dropset", "rest-pause", "myo-reps"] as const;

export const DAY_KEY_RE = /^[a-z0-9-]{1,32}$/;
export const GROUP_RE = /^[A-Z]$/;

const nonNeg = z.number().min(0);

/** Число або `{ min, max }` (JSON Schema `$defs/range`). */
export const rangeSchema = z.union([nonNeg, z.strictObject({ min: nonNeg, max: nonNeg })]);
export type PlanRange = z.infer<typeof rangeSchema>;

export const planProgressionSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("linear"),
    increment: z.number().gt(0),
    every: z.enum(["session", "week"]).optional(),
    failAfter: z.number().int().min(1).max(5).optional(),
    deloadPercent: z.number().min(0).max(30).optional(),
  }),
  z.strictObject({ type: z.literal("double"), increment: z.number().gt(0) }),
  z.strictObject({ type: z.literal("rir") }),
  z.strictObject({ type: z.literal("none") }),
]);
export type PlanProgression = z.infer<typeof planProgressionSchema>;

export const planWeekSchema = z.strictObject({
  week: z.number().int().min(1).max(16),
  label: z.string().max(40).optional(),
  deload: z.boolean().optional(),
  setsFactor: z.number().min(0.3).max(1.5).optional(),
  loadFactor: z.number().min(0.5).max(1.2).optional(),
  rirDelta: z.number().int().min(-2).max(4).optional(),
});

export const planItemLoadSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("weight"), value: nonNeg }),
  z.strictObject({ type: z.literal("percent1rm"), value: z.number().min(30).max(100) }),
  z.strictObject({ type: z.literal("bodyweight") }),
]);

export const planItemSchema = z
  .strictObject({
    exercise: z.string().min(2).max(80),
    exerciseUk: z.string().max(80).optional(),
    group: z.string().regex(GROUP_RE).optional(),
    sets: z.number().int().min(1).max(10),
    reps: rangeSchema.optional(),
    durationSec: rangeSchema.optional(),
    rir: rangeSchema.optional(),
    rpe: rangeSchema.optional(),
    restSec: z.number().int().min(0).max(600).optional(),
    warmupSets: z.number().int().min(0).max(5).optional(),
    technique: z.enum(TECHNIQUES).optional(),
    load: planItemLoadSchema.optional(),
    progression: planProgressionSchema.optional(),
    notes: z.string().max(300).optional(),
  })
  .superRefine((item, ctx) => {
    // JSON Schema: oneOf [required reps, required durationSec]; not required [rir, rpe].
    const hasReps = item.reps !== undefined;
    const hasDuration = item.durationSec !== undefined;
    if (hasReps === hasDuration) {
      ctx.addIssue({
        code: "custom",
        path: hasReps ? ["durationSec"] : [],
        message: hasReps ? "reps_and_duration" : "reps_or_duration",
      });
    }
    if (item.rir !== undefined && item.rpe !== undefined) {
      ctx.addIssue({ code: "custom", path: ["rpe"], message: "rir_and_rpe" });
    }
  });
export type PlanItem = z.infer<typeof planItemSchema>;

export const planDaySchema = z.strictObject({
  key: z.string().regex(DAY_KEY_RE),
  name: z.string().min(1).max(40),
  nameUk: z.string().max(40).optional(),
  weekday: z.number().int().min(1).max(7).optional(),
  notes: z.string().max(500).optional(),
  exercises: z.array(planItemSchema).min(1).max(15),
});
export type PlanDay = z.infer<typeof planDaySchema>;

/** Увесь файл lifeos.sport-plan v1 (лише схема; семантика — `checkPlanSemantics`). */
export const sportPlanSchema = z.strictObject({
  format: z.literal(PLAN_FORMAT),
  version: z.literal(PLAN_FORMAT_VERSION),
  name: z.string().min(1).max(80),
  nameUk: z.string().max(80).optional(),
  goal: z.enum(PLAN_GOALS).optional(),
  units: z.enum(["kg", "lb"]),
  lengthWeeks: z.number().int().min(1).max(16),
  daysPerWeek: z.number().int().min(1).max(7),
  notes: z.string().max(2000).optional(),
  progression: planProgressionSchema.optional(),
  weeks: z.array(planWeekSchema).min(1).max(16),
  days: z.array(planDaySchema).min(1).max(7),
});
export type SportPlan = z.infer<typeof sportPlanSchema>;
