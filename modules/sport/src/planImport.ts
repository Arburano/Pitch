// Команди плану з ШІ й стартових планів (S4): шаблон, перевірка відповіді, імпорт, стартові.
// docs/sport/plan-template.md, docs/sport/PLAN.md «Команди». Мутації (`import`,
// `starter.create`) від агента стають пропозиціями — це робить Registry за `mutates: true`.

import { defineCommand, type RunMeta } from "@study/commands";
import { uuidv7 } from "@study/core";
import { schema } from "@study/db";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import fiveByFive from "../data/starters/5x5.json";
import fullBody from "../data/starters/full-body.json";
import pushPullLegs from "../data/starters/push-pull-legs.json";
import upperLower from "../data/starters/upper-lower.json";
import { nowMs, readSettings, repos, type SportCtx, todayOf } from "./context";
import { SportError } from "./errors";
import { allExercises, type ExerciseView, exerciseAliasAdd, exerciseIndex } from "./exercises";
import { historySets } from "./history";
import { addDays, isDate, weekStartOf } from "./logic/dates";
import { e1rm } from "./logic/e1rm";
import { EQUIPMENT, MUSCLE_GROUPS, normalizeText } from "./logic/library";
import { setsPerMuscle } from "./logic/muscles";
import { buildMatcher, equipmentInName, type NameMatch } from "./logic/nameMatch";
import { checkPlanText, fixText, type PlanCheckResult, type PlanIssue } from "./logic/planCheck";
import { type PlanPreview, planPreview, planToDraft } from "./logic/planConvert";
import { PLAN_GOALS, type SportPlan, sportPlanSchema } from "./logic/planFormat";
import {
  type BestLine,
  bestsLabel,
  experienceLabel,
  goalLabel,
  laggingLabel,
  renderTemplate,
  templateFileName,
  weekdaysLabel,
} from "./logic/planTemplate";
import { isWorkSet } from "./logic/sets";
import { fromGrams, type WeightUnit } from "./logic/units";
import { createPlan, type PlanDetail, planActivate, planDraftSchema, planGet } from "./plans";

const langSchema = z.enum(["uk", "en"]).default("uk");
const TEXT_MAX = 200_000;
const DAY_MS = 86_400_000;

// ── Шаблон ──

/** Скільки назв бібліотеки йде в шаблон (docs/sport/plan-template.md, `{{exerciseList}}`). */
export const TEMPLATE_EXERCISES = 150;
/** Скільки найкращих результатів (e1RM) за 8 тижнів. */
export const TEMPLATE_BESTS = 12;

const LEVEL_ORDER: Record<string, number> = { beginner: 0, intermediate: 1, expert: 2 };
const SKIP_CATEGORIES = new Set(["stretching", "cardio"]);

/** Назви для шаблону: свої вправи, потім з українською назвою (вживані), потім за рівнем. */
export function templateExerciseList(
  all: readonly ExerciseView[],
  equipment: readonly string[],
): string[] {
  const allowed = new Set([...equipment, "body only"]);
  const known = equipment.some((e) => (EQUIPMENT as readonly string[]).includes(e));
  const rank = (e: ExerciseView) =>
    (e.source === "custom" ? 0 : e.nameUk ? 1 : 2) * 10 + (LEVEL_ORDER[e.level ?? ""] ?? 1);
  return all
    .filter((e) => !e.archived && !SKIP_CATEGORIES.has(e.category ?? ""))
    .filter(
      (e) => e.source === "custom" || !known || e.equipment === null || allowed.has(e.equipment),
    )
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .slice(0, TEMPLATE_EXERCISES)
    .map((e) => e.name);
}

async function bestsFor(ctx: SportCtx, units: WeightUnit, formula: "epley" | "brzycki") {
  const since = nowMs(ctx) - 56 * DAY_MS;
  const { sets } = await historySets(ctx);
  const best = new Map<string, { g: number; load: number; reps: number; rir: number | null }>();
  for (const s of sets) {
    // Лише вага снаряда: вага тіла в шаблон не йде (рішення 9).
    if (!isWorkSet(s) || (s.completedAt ?? 0) < since) continue;
    const g = e1rm(s.loadG, s.reps, s.rir, formula);
    if (g === null || s.loadG === null || s.reps === null) continue;
    const cur = best.get(s.exerciseKey);
    if (!cur || g > cur.g)
      best.set(s.exerciseKey, { g, load: s.loadG, reps: s.reps, rir: s.rir ?? null });
  }
  const names = await exerciseIndex(ctx);
  return [...best.entries()]
    .sort((a, b) => b[1].g - a[1].g)
    .slice(0, TEMPLATE_BESTS)
    .map(
      ([key, b]): BestLine => ({
        name: names.get(key)?.name ?? key,
        e1rm: fromGrams(b.g, units, 1),
        load: fromGrams(b.load, units, 1),
        reps: b.reps,
        rir: b.rir,
      }),
    );
}

async function laggingFor(ctx: SportCtx) {
  const since = nowMs(ctx) - 28 * DAY_MS;
  const { sets } = await historySets(ctx);
  const names = await exerciseIndex(ctx);
  const recent = sets.filter((s) => (s.completedAt ?? 0) >= since);
  const counts = setsPerMuscle(recent, (k) => names.get(k));
  const perWeek: Record<string, number> = {};
  for (const m of MUSCLE_GROUPS) if (m !== "obliques") perWeek[m] = counts[m] / 4;
  return perWeek;
}

async function experienceFor(ctx: SportCtx, lang: "uk" | "en") {
  const done = await repos(ctx).workouts.list(inArray(schema.spWorkout.status, ["done"]));
  if (!done.length) return null;
  const today = todayOf(ctx);
  const yearAgo = addDays(today, -365);
  const weeks = new Set(
    done.filter((w) => w.localDate >= yearAgo).map((w) => weekStartOf(w.localDate)),
  );
  const first = done.map((w) => w.localDate).sort()[0] ?? null;
  return experienceLabel(weeks.size, first, lang);
}

export const planTemplate = defineCommand({
  id: "sport.plan.template",
  summary:
    "Build the markdown prompt for any LLM to write a plan (goal, days, minutes, equipment, limitations, recent bests); returns { markdown, fileName }",
  input: z.object({
    goal: z.enum(PLAN_GOALS).default("hypertrophy"),
    daysPerWeek: z.number().int().min(1).max(7).default(3),
    sessionMinutes: z.number().int().min(15).max(240).default(60),
    equipment: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    limitations: z.string().max(500).default(""),
    includeBests: z.boolean().default(true),
    includeLagging: z.boolean().default(false),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
    language: langSchema,
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const lang = input.language;
    const settings = await readSettings(ctx);
    const today = todayOf(ctx);
    const bests = input.includeBests
      ? await bestsFor(ctx, settings.units, settings.e1rmFormula)
      : [];
    const anyEquipment = lang === "uk" ? "будь-яке (повний зал)" : "any (full gym)";
    const markdown = renderTemplate(lang, {
      goal: goalLabel(input.goal, lang),
      daysPerWeek: String(input.daysPerWeek),
      minutes: String(input.sessionMinutes),
      weekdays: weekdaysLabel(input.weekdays, lang),
      equipment: input.equipment.length ? input.equipment.join(", ") : anyEquipment,
      limits: input.limitations.trim().replace(/\s*\n\s*/g, "; "),
      experience: await experienceFor(ctx, lang),
      units: settings.units,
      bests: bests.length ? bestsLabel(bests, settings.units) : null,
      lagging: input.includeLagging ? laggingLabel(await laggingFor(ctx)) : null,
      exerciseList: templateExerciseList(await allExercises(ctx), input.equipment).join("; "),
      today,
    });
    return { markdown, fileName: templateFileName(today) };
  },
});

// ── Перевірка й зіставлення ──

export interface MappingEntry extends NameMatch {
  /** Скільки разів назва трапляється в плані. */
  occurrences: number;
}

/** Унікальні назви вправ плану з кандидатами з бібліотеки (без архівних). */
export async function planNameMatches(ctx: SportCtx, plan: SportPlan): Promise<MappingEntry[]> {
  const match = buildMatcher((await allExercises(ctx)).filter((e) => !e.archived));
  const byName = new Map<string, MappingEntry>();
  for (const day of plan.days) {
    for (const it of day.exercises) {
      const n = normalizeText(it.exercise);
      const cur = byName.get(n);
      if (cur) cur.occurrences++;
      else byName.set(n, { ...match(it.exercise.trim(), it.exerciseUk ?? null), occurrences: 1 });
    }
  }
  return [...byName.values()];
}

export interface ValidateResult extends Omit<PlanCheckResult, "fixes"> {
  fixes: (PlanCheckResult["fixes"][number] & { text: string })[];
  preview: PlanPreview | null;
  mapping: MappingEntry[];
}

async function validate(ctx: SportCtx, text: string, lang: "uk" | "en"): Promise<ValidateResult> {
  const check = checkPlanText(text, lang);
  return {
    ...check,
    fixes: check.fixes.map((f) => ({ ...f, text: fixText(f, lang) })),
    preview: check.plan ? planPreview(check.plan) : null,
    mapping: check.plan ? await planNameMatches(ctx, check.plan) : [],
  };
}

export const planImportValidate = defineCommand({
  id: "sport.plan.import.validate",
  summary:
    "Check an LLM reply with a lifeos.sport-plan JSON: safe auto-fixes, errors with JSON paths and a message to paste back, preview and exercise name matches",
  input: z.object({ text: z.string().min(1).max(TEXT_MAX), language: langSchema }),
  mutates: false,
  run: async (input, ctx: SportCtx) => validate(ctx, input.text, input.language),
});

// ── Імпорт ──

const muscleEnum = z.enum(MUSCLE_GROUPS);
const createSpec = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  nameUk: z.string().trim().max(80).nullable().optional(),
  primary: z.array(muscleEnum).max(6).optional(),
  secondary: z.array(muscleEnum).max(10).optional(),
  equipment: z.enum(EQUIPMENT).nullable().optional(),
  mechanic: z.enum(["compound", "isolation"]).nullable().optional(),
  mode: z.enum(["reps", "time", "distance"]).optional(),
});
type CreateSpec = z.infer<typeof createSpec>;

/** Рішення для назви з плану: ключ вправи, `"create"` або `{ create: {...} }`. */
export const mappingChoiceSchema = z.union([
  z.string().trim().min(1).max(200),
  z.object({ key: z.string().trim().min(3).max(200) }),
  z.object({ create: createSpec }),
]);
export type MappingChoice = z.infer<typeof mappingChoiceSchema>;

function issuesText(issues: readonly PlanIssue[]) {
  return issues.map((e) => `- ${e.path || "JSON"} — ${e.message}`).join("\n");
}

async function createCustomExercise(
  ctx: SportCtx,
  name: string,
  spec: CreateSpec,
  timed: boolean,
  nameUk: string | null,
) {
  const guess = equipmentInName(name);
  const primary = spec.primary ?? [];
  const row = await repos(ctx).exercises.insert({
    key: `custom:${uuidv7(nowMs(ctx))}`,
    source: "custom",
    name: spec.name ?? name,
    nameUk: spec.nameUk !== undefined ? spec.nameUk : nameUk,
    primaryJson: JSON.stringify(primary),
    secondaryJson: JSON.stringify((spec.secondary ?? []).filter((m) => !primary.includes(m))),
    equipment:
      spec.equipment !== undefined ? spec.equipment : (guess as (typeof EQUIPMENT)[number] | null),
    mechanic: spec.mechanic ?? null,
    mode: spec.mode ?? (timed ? "time" : "reps"),
    aliasesJson: "[]",
    incrementG: null,
    notes: null,
    archived: false,
  });
  return row.key;
}

export interface ImportResult {
  plan: PlanDetail;
  activated: boolean;
  /** Створені свої вправи. */
  created: { name: string; key: string }[];
  /** Назви моделі, збережені як синоніми вибраних вправ. */
  aliased: { key: string; alias: string }[];
  fixes: ValidateResult["fixes"];
  warnings: PlanIssue[];
}

type Resolution =
  | { kind: "key"; key: string; alias: boolean }
  | { kind: "create"; spec: CreateSpec };

export const planImport = defineCommand({
  id: "sport.plan.import",
  summary:
    'Import a lifeos.sport-plan reply as a draft plan (original text kept); mapping: plan exercise name → exercise key, "create" or { create }; optionally activate',
  input: z.object({
    text: z.string().min(1).max(TEXT_MAX),
    mapping: z.record(z.string().max(80), mappingChoiceSchema).default({}),
    activate: z.boolean().default(false),
    startDate: z.string().refine(isDate, "YYYY-MM-DD").optional(),
    language: langSchema,
  }),
  mutates: true,
  run: async (input, ctx: SportCtx, meta?: RunMeta): Promise<ImportResult> => {
    const lang = input.language;
    const check = await validate(ctx, input.text, lang);
    if (!check.plan) {
      throw new SportError("invalid", `Plan is not valid:\n${issuesText(check.errors)}`);
    }
    const plan = check.plan;
    const mapping = new Map<string, MappingChoice>();
    for (const [k, v] of Object.entries(input.mapping)) mapping.set(normalizeText(k), v);
    const known = await exerciseIndex(ctx);

    // 1. Рішення для кожної назви — до будь-яких записів.
    const resolved = new Map<string, Resolution>();
    const unresolved: string[] = [];
    for (const m of check.mapping) {
      const n = normalizeText(m.name);
      const choice = mapping.get(n);
      if (choice !== undefined) {
        if (choice === "create") resolved.set(n, { kind: "create", spec: {} });
        else if (typeof choice === "object" && "create" in choice)
          resolved.set(n, { kind: "create", spec: choice.create });
        else {
          const key = typeof choice === "string" ? choice : choice.key;
          const ex = known.get(key);
          if (!ex)
            throw new SportError(
              "not_found",
              `Exercise ${key} not found (mapping for "${m.name}")`,
            );
          resolved.set(n, { kind: "key", key, alias: m.status !== "exact" || m.best?.key !== key });
        }
      } else if ((m.status === "exact" || m.status === "auto") && m.best) {
        resolved.set(n, { kind: "key", key: m.best.key, alias: m.status === "auto" });
      } else if (m.status === "create") {
        resolved.set(n, { kind: "create", spec: {} });
      } else {
        const options = m.candidates
          .map((c) => `${c.key} (${Math.round(c.confidence * 100)}%)`)
          .join(", ");
        unresolved.push(`"${m.name}": ${options}`);
      }
    }
    if (unresolved.length) {
      throw new SportError(
        "invalid",
        `Choose an exercise (mapping) or "create" for:\n- ${unresolved.join("\n- ")}`,
      );
    }

    // 2. Чернетка з тимчасовими ключами — перевірка форми до запису.
    const source = meta?.caller === "agent" ? "agent" : "llm";
    const draftOf = (keyOf: (name: string) => string) => ({
      ...planToDraft(plan, keyOf),
      source: source as "agent" | "llm",
      sourceText: input.text,
    });
    const pre = planDraftSchema.safeParse(draftOf(() => "custom:pending"));
    if (!pre.success) throw new SportError("invalid", z.prettifyError(pre.error));

    // 3. Свої вправи й синоніми.
    const keys = new Map<string, string>();
    const created: ImportResult["created"] = [];
    const aliased: ImportResult["aliased"] = [];
    const items = plan.days.flatMap((d) => d.exercises);
    for (const m of check.mapping) {
      const n = normalizeText(m.name);
      const r = resolved.get(n);
      if (!r) continue;
      if (r.kind === "create") {
        const timed = items.some(
          (it) => normalizeText(it.exercise) === n && it.durationSec !== undefined,
        );
        const key = await createCustomExercise(ctx, m.name, r.spec, timed, m.nameUk);
        keys.set(n, key);
        created.push({ name: r.spec.name ?? m.name, key });
      } else {
        keys.set(n, r.key);
        if (r.alias) {
          await exerciseAliasAdd.run({ key: r.key, alias: m.name.slice(0, 80) }, ctx);
          aliased.push({ key: r.key, alias: m.name });
        }
      }
    }

    // 4. План (оригінальний текст відповіді — без змін) і, за бажанням, активація.
    const detail = await createPlan(
      ctx,
      draftOf((name) => keys.get(normalizeText(name)) ?? ""),
    );
    let activated = false;
    if (input.activate) {
      await planActivate.run(
        { id: detail.id, ...(input.startDate ? { startDate: input.startDate } : {}) },
        ctx,
      );
      activated = true;
    }
    return {
      plan: activated ? await planGet.run({ id: detail.id }, ctx) : detail,
      activated,
      created,
      aliased,
      fixes: check.fixes,
      warnings: check.warnings,
    };
  },
});

// ── Стартові плани ──

export const STARTER_IDS = ["full-body", "upper-lower", "push-pull-legs", "5x5"] as const;
export type StarterId = (typeof STARTER_IDS)[number];

const STARTER_FILES: Record<StarterId, unknown> = {
  "full-body": fullBody,
  "upper-lower": upperLower,
  "push-pull-legs": pushPullLegs,
  "5x5": fiveByFive,
};

/** Стартовий план як lifeos.sport-plan v1 (файли modules/sport/data/starters/*.json). */
export function starterPlan(id: StarterId): SportPlan {
  return sportPlanSchema.parse(STARTER_FILES[id]);
}

/** Крок у фунтах для стартових планів, записаних у кг: 2,5 кг → 5 lb, 1,25 → 2,5, 5 → 10. */
export function kgIncrementToLb(kg: number): number {
  return Math.max(2.5, Math.round((kg * 2.2) / 2.5) * 2.5);
}

/** Стартовий план в одиницях користувача (стартові записані в кг без стартових ваг). */
export function starterInUnits(plan: SportPlan, units: WeightUnit): SportPlan {
  if (plan.units === units) return plan;
  const conv = (p: SportPlan["progression"]) =>
    p && (p.type === "double" || p.type === "linear")
      ? { ...p, increment: kgIncrementToLb(p.increment) }
      : p;
  const copy = structuredClone(plan);
  copy.units = units;
  if (copy.progression) copy.progression = conv(copy.progression);
  for (const d of copy.days) {
    for (const it of d.exercises) {
      if (it.progression) it.progression = conv(it.progression);
    }
  }
  return copy;
}

export const planStarterList = defineCommand({
  id: "sport.plan.starter.list",
  summary:
    "List the 4 built-in starter plans (Full Body, Upper/Lower, Push/Pull/Legs, 5x5) with days and exercises",
  input: z.object({}),
  mutates: false,
  run: async () =>
    STARTER_IDS.map((id) => {
      const p = starterPlan(id);
      return { id, notes: p.notes ?? null, ...planPreview(p) };
    }),
});

export const planStarterCreate = defineCommand({
  id: "sport.plan.starter.create",
  summary: "Create a draft plan from a starter (in the user's units); optionally activate it",
  input: z.object({
    id: z.enum(STARTER_IDS),
    activate: z.boolean().default(false),
    startDate: z.string().refine(isDate, "YYYY-MM-DD").optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<PlanDetail> => {
    const settings = await readSettings(ctx);
    const plan = starterInUnits(starterPlan(input.id), settings.units);
    const matches = await planNameMatches(ctx, plan);
    const keys = new Map<string, string>();
    for (const m of matches) {
      if (m.status !== "exact" || !m.best) {
        throw new SportError("conflict", `Starter exercise "${m.name}" is not in the library`);
      }
      keys.set(normalizeText(m.name), m.best.key);
    }
    const detail = await createPlan(ctx, {
      ...planToDraft(plan, (name) => keys.get(normalizeText(name)) ?? ""),
      source: "starter",
    });
    if (!input.activate) return detail;
    await planActivate.run(
      { id: detail.id, ...(input.startDate ? { startDate: input.startDate } : {}) },
      ctx,
    );
    return planGet.run({ id: detail.id }, ctx);
  },
});
