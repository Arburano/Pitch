// zod-схеми JSON-колонок плану (збережений формат; ваги — цілі грами).
// Формат імпорту lifeos.sport-plan (кг/lb у числах) перетворюється в цей у S4.

import { z } from "zod";
import { MUSCLE_GROUPS } from "./logic/library";
import type { PlanLoad, Progression, WeekSpec } from "./logic/progression";

const incrementG = z.number().int().min(1).max(50_000);

export const progressionSchema: z.ZodType<Progression> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("double"), incrementG: incrementG.optional() }),
  z.object({
    type: z.literal("linear"),
    incrementG: incrementG.optional(),
    every: z.enum(["session", "week"]).optional(),
    failAfter: z.number().int().min(1).max(5).optional(),
    deloadPercent: z.number().min(0).max(30).optional(),
  }),
  z.object({ type: z.literal("rir") }),
  z.object({ type: z.literal("none") }),
]);

export const weekSpecSchema: z.ZodType<WeekSpec> = z.object({
  week: z.number().int().min(1).max(16),
  label: z.string().max(40).optional(),
  deload: z.boolean().optional(),
  setsFactor: z.number().min(0.3).max(1.5).optional(),
  loadFactor: z.number().min(0.5).max(1.2).optional(),
  rirDelta: z.number().int().min(-2).max(4).optional(),
});

export const planLoadSchema: z.ZodType<PlanLoad> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("weight"), loadG: z.number().int().min(0).max(1_000_000) }),
  z.object({ kind: z.literal("percent1rm"), value: z.number().min(30).max(100) }),
  z.object({ kind: z.literal("bodyweight") }),
]);

export const muscleListSchema = z.array(z.enum(MUSCLE_GROUPS)).max(15);
export const stringListSchema = z.array(z.string()).max(100);
export const weeksSchema = z.array(weekSpecSchema).max(16);
