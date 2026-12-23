import { defineCommand } from "@study/commands";
import { uuidv7 } from "@study/core";
import { schema } from "@study/db";
import { z } from "zod";
import exercisesJson from "../data/exercises.json";
import postureJson from "../data/posture.json";
import ukJson from "../data/uk.json";
import { type ExerciseRow, nowMs, parseJson, repos, rowExists, type SportCtx } from "./context";
import { SportError } from "./errors";
import {
  EQUIPMENT,
  type ExerciseMode,
  type LibraryEntry,
  type LibraryExercise,
  MUSCLE_GROUPS,
  type MuscleGroup,
  normalizeText,
  searchExercises,
  type UkNames,
  withUk,
} from "./logic/library";
import { muscleListSchema, stringListSchema } from "./schemas";
import { sportKeys, uuidv5 } from "./uuid";

let builtin: LibraryEntry[] | null = null;

/** Вбудована бібліотека (free-exercise-db, вправи для постави й стоп, українські назви). */
export function builtinLibrary(): LibraryEntry[] {
  builtin ??= [
    ...withUk(exercisesJson as LibraryExercise[], ukJson as UkNames),
    ...withUk(postureJson.exercises as LibraryExercise[], postureJson.uk as UkNames),
  ];
  return builtin;
}

const libraryOf = (ctx: SportCtx) => ctx.library ?? builtinLibrary();

/** Вправа так, як її бачать UI, CLI й агент: бібліотека + надбудова або своя. */
export interface ExerciseView {
  key: string;
  source: "library" | "custom";
  name: string;
  nameUk: string | null;
  cueUk: string | null;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  equipment: string | null;
  mechanic: string | null;
  mode: ExerciseMode;
  level: string | null;
  category: string | null;
  aliases: string[];
  /** Крок прогресії, г; null — з налаштувань. */
  incrementG: number | null;
  notes: string | null;
  archived: boolean;
  /** id рядка `sp_exercise` (надбудова чи своя), якщо є. */
  rowId: string | null;
}

const uniq = (xs: readonly string[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const n = normalizeText(x);
    if (!n || seen.has(n)) return false;
    seen.add(n);
    return true;
  });
};

/** Найновіший живий рядок на ключ (дві надбудови з різних пристроїв — LWW на читанні). */
async function rowsByKey(ctx: SportCtx): Promise<Map<string, ExerciseRow>> {
  const out = new Map<string, ExerciseRow>();
  for (const r of await repos(ctx).exercises.list()) {
    const cur = out.get(r.key);
    if (!cur || r.rev > cur.rev) out.set(r.key, r);
  }
  return out;
}

function fromLibrary(e: LibraryEntry, overlay: ExerciseRow | undefined): ExerciseView {
  return {
    key: e.key,
    source: "library",
    name: e.name,
    nameUk: overlay?.nameUk ?? e.nameUk,
    cueUk: e.cueUk,
    primary: [...e.primary],
    secondary: [...e.secondary],
    equipment: e.equipment,
    mechanic: e.mechanic,
    mode: e.mode,
    level: e.level,
    category: e.category,
    aliases: uniq([...e.aliases, ...parseJson(overlay?.aliasesJson, stringListSchema, [])]),
    incrementG: overlay?.incrementG ?? null,
    notes: overlay?.notes ?? null,
    archived: overlay?.archived ?? false,
    rowId: overlay?.id ?? null,
  };
}

function fromCustom(r: ExerciseRow): ExerciseView {
  return {
    key: r.key,
    source: "custom",
    name: r.name,
    nameUk: r.nameUk,
    cueUk: null,
    primary: parseJson(r.primaryJson, muscleListSchema, []),
    secondary: parseJson(r.secondaryJson, muscleListSchema, []),
    equipment: r.equipment,
    mechanic: r.mechanic,
    mode: r.mode,
    level: null,
    category: null,
    aliases: parseJson(r.aliasesJson, stringListSchema, []),
    incrementG: r.incrementG,
    notes: r.notes,
    archived: r.archived,
    rowId: r.id,
  };
}

/** Усі вправи: бібліотека з надбудовами + свої (включно з архівними). */
export async function allExercises(ctx: SportCtx): Promise<ExerciseView[]> {
  const rows = await rowsByKey(ctx);
  const out = libraryOf(ctx).map((e) => fromLibrary(e, rows.get(e.key)));
  for (const r of rows.values()) if (r.source === "custom") out.push(fromCustom(r));
  return out;
}

/** Покажчик ключ → вправа (для мʼязів, назв у плані й тренуванні). */
export async function exerciseIndex(ctx: SportCtx): Promise<Map<string, ExerciseView>> {
  return new Map((await allExercises(ctx)).map((e) => [e.key, e]));
}

export async function getExercise(ctx: SportCtx, key: string): Promise<ExerciseView | null> {
  const rows = await rowsByKey(ctx);
  if (key.startsWith("custom:")) {
    const r = rows.get(key);
    return r && r.source === "custom" ? fromCustom(r) : null;
  }
  const e = libraryOf(ctx).find((x) => x.key === key);
  return e ? fromLibrary(e, rows.get(key)) : null;
}

export async function requireExercise(ctx: SportCtx, key: string): Promise<ExerciseView> {
  const e = await getExercise(ctx, key);
  if (!e) throw new SportError("not_found", `Exercise ${key} not found`);
  return e;
}

const muscleEnum = z.enum(MUSCLE_GROUPS);
const keySchema = z.string().trim().min(3).max(200);

export const exerciseSearch = defineCommand({
  id: "sport.exercise.search",
  summary:
    "Search exercises (library + custom) by English/Ukrainian name or alias, muscle, equipment",
  input: z.object({
    q: z.string().max(100).default(""),
    muscle: z.union([muscleEnum, z.array(muscleEnum)]).optional(),
    includeSecondary: z.boolean().default(false),
    equipment: z.union([z.enum(EQUIPMENT), z.array(z.enum(EQUIPMENT))]).optional(),
    source: z.enum(["library", "custom"]).optional(),
    includeArchived: z.boolean().default(false),
    limit: z.number().int().min(1).max(1000).default(50),
  }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const all = (await allExercises(ctx)).filter(
      (e) => (input.includeArchived || !e.archived) && (!input.source || e.source === input.source),
    );
    // Свої вправи — першими при рівному збігу: searchExercises стабільний для порожнього запиту.
    const ordered = [
      ...all.filter((e) => e.source === "custom"),
      ...all.filter((e) => e.source === "library"),
    ];
    const items = searchExercises(ordered, input.q, {
      ...(input.muscle ? { muscle: input.muscle } : {}),
      ...(input.equipment ? { equipment: input.equipment } : {}),
      includeSecondary: input.includeSecondary,
    });
    return { total: items.length, items: items.slice(0, input.limit) };
  },
});

export const exerciseGet = defineCommand({
  id: "sport.exercise.get",
  summary: "Show one exercise with muscles, aliases, notes and English instructions",
  input: z.object({ key: keySchema }),
  mutates: false,
  run: async (input, ctx: SportCtx) => {
    const e = await requireExercise(ctx, input.key);
    let instructions: string[] = [];
    if (e.source === "library") {
      const data = (await import("../data/instructions.json")).default as Record<string, string[]>;
      instructions = data[e.key] ?? [];
    }
    return { ...e, instructions };
  },
});

const exerciseFields = {
  nameUk: z.string().trim().max(80).nullable().optional(),
  primary: z.array(muscleEnum).min(1).max(6),
  secondary: z.array(muscleEnum).max(10).default([]),
  equipment: z.enum(EQUIPMENT).nullable().default(null),
  mechanic: z.enum(["compound", "isolation"]).nullable().default(null),
  mode: z.enum(["reps", "time", "distance"]).default("reps"),
  aliases: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  incrementG: z.number().int().min(1).max(50_000).nullable().default(null),
  notes: z.string().max(2000).nullable().default(null),
};

export const exerciseAdd = defineCommand({
  id: "sport.exercise.add",
  summary: "Add a custom exercise (key custom:<uuid>) with muscles, equipment and aliases",
  input: z.object({ name: z.string().trim().min(2).max(80), ...exerciseFields }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<ExerciseView> => {
    const n = normalizeText(input.name);
    const clash = (await allExercises(ctx)).find(
      (e) => e.source === "custom" && !e.archived && normalizeText(e.name) === n,
    );
    if (clash)
      throw new SportError(
        "conflict",
        `Custom exercise "${input.name}" already exists (${clash.key})`,
      );
    const row = await repos(ctx).exercises.insert({
      key: `custom:${uuidv7(nowMs(ctx))}`,
      source: "custom",
      name: input.name,
      nameUk: input.nameUk ?? null,
      primaryJson: JSON.stringify(input.primary),
      secondaryJson: JSON.stringify(input.secondary.filter((m) => !input.primary.includes(m))),
      equipment: input.equipment,
      mechanic: input.mechanic,
      mode: input.mode,
      aliasesJson: JSON.stringify(uniq(input.aliases)),
      incrementG: input.incrementG,
      notes: input.notes,
      archived: false,
    });
    return fromCustom(row);
  },
});

/** Рядок надбудови бібліотечної вправи: наявний або новий з детермінованим id. */
async function ensureOverlay(ctx: SportCtx, e: ExerciseView): Promise<ExerciseRow> {
  const { exercises } = repos(ctx);
  if (e.rowId) return (await exercises.get(e.rowId)) as ExerciseRow;
  const id = await uuidv5(sportKeys.overlay(e.key));
  const taken = await rowExists(ctx, schema.spExercise, id);
  return exercises.insert({
    ...(taken ? {} : { id }),
    key: e.key,
    source: "library",
    name: e.name,
    nameUk: null,
    primaryJson: JSON.stringify(e.primary),
    secondaryJson: JSON.stringify(e.secondary),
    equipment: e.equipment,
    mechanic: e.mechanic,
    mode: e.mode,
    aliasesJson: "[]",
    incrementG: null,
    notes: null,
    archived: false,
  });
}

/** Лише ці поля можна змінити в бібліотечній вправі (решта — дані free-exercise-db). */
const OVERLAY_FIELDS = new Set(["nameUk", "aliases", "incrementG", "notes"]);

export const exerciseUpdate = defineCommand({
  id: "sport.exercise.update",
  summary:
    "Change an exercise: custom — any field; library — only nameUk, aliases, incrementG, notes (stored as an overlay)",
  input: z.object({
    key: keySchema,
    name: z.string().trim().min(2).max(80).optional(),
    nameUk: exerciseFields.nameUk,
    primary: exerciseFields.primary.optional(),
    secondary: z.array(muscleEnum).max(10).optional(),
    equipment: z.enum(EQUIPMENT).nullable().optional(),
    mechanic: z.enum(["compound", "isolation"]).nullable().optional(),
    mode: z.enum(["reps", "time", "distance"]).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    incrementG: z.number().int().min(1).max(50_000).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<ExerciseView> => {
    const e = await requireExercise(ctx, input.key);
    const { key: _key, ...fields } = input;
    const given = Object.keys(fields).filter(
      (k) => (fields as Record<string, unknown>)[k] !== undefined,
    );
    if (e.source === "library") {
      const bad = given.filter((k) => !OVERLAY_FIELDS.has(k));
      if (bad.length) {
        throw new SportError("invalid", `Library exercise fields are read-only: ${bad.join(", ")}`);
      }
    }
    const row =
      e.source === "library"
        ? await ensureOverlay(ctx, e)
        : await repos(ctx).exercises.get(e.rowId as string);
    if (!row) throw new SportError("not_found", `Exercise ${input.key} not found`);
    const patch: Partial<ExerciseRow> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.nameUk !== undefined) patch.nameUk = input.nameUk;
    if (input.primary !== undefined) patch.primaryJson = JSON.stringify(input.primary);
    if (input.secondary !== undefined) patch.secondaryJson = JSON.stringify(input.secondary);
    if (input.equipment !== undefined) patch.equipment = input.equipment;
    if (input.mechanic !== undefined) patch.mechanic = input.mechanic;
    if (input.mode !== undefined) patch.mode = input.mode;
    if (input.aliases !== undefined) patch.aliasesJson = JSON.stringify(uniq(input.aliases));
    if (input.incrementG !== undefined) patch.incrementG = input.incrementG;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (Object.keys(patch).length) await repos(ctx).exercises.update(row.id, patch);
    return requireExercise(ctx, input.key);
  },
});

export const exerciseAliasAdd = defineCommand({
  id: "sport.exercise.alias.add",
  summary: "Add a search/import alias to an exercise (library or custom)",
  input: z.object({ key: keySchema, alias: z.string().trim().min(1).max(80) }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<ExerciseView> => {
    const e = await requireExercise(ctx, input.key);
    const row =
      e.source === "library"
        ? await ensureOverlay(ctx, e)
        : await repos(ctx).exercises.get(e.rowId as string);
    if (!row) throw new SportError("not_found", `Exercise ${input.key} not found`);
    const own = parseJson(row.aliasesJson, stringListSchema, []);
    const next = uniq([...own, input.alias]);
    if (next.length !== own.length) {
      await repos(ctx).exercises.update(row.id, { aliasesJson: JSON.stringify(next) });
    }
    return requireExercise(ctx, input.key);
  },
});

export const exerciseArchive = defineCommand({
  id: "sport.exercise.archive",
  summary: "Hide an exercise from search (archived: false brings it back); history is kept",
  input: z.object({ key: keySchema, archived: z.boolean().default(true) }),
  mutates: true,
  run: async (input, ctx: SportCtx): Promise<ExerciseView> => {
    const e = await requireExercise(ctx, input.key);
    if (e.archived !== input.archived) {
      const row = e.source === "library" ? await ensureOverlay(ctx, e) : { id: e.rowId as string };
      await repos(ctx).exercises.update(row.id, { archived: input.archived });
    }
    return requireExercise(ctx, input.key);
  },
});
