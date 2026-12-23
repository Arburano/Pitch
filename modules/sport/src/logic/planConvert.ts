// lifeos.sport-plan v1 → чернетка `createPlan` (ваги в грамах, діапазони — min/max колонки)
// і короткий перегляд плану для екрана «Імпорт». Чиста логіка.

import type { PlanItem, PlanProgression, PlanRange, SportPlan } from "./planFormat";
import type { PlanLoad, Progression } from "./progression";
import { toGrams, type WeightUnit } from "./units";

export interface DraftItem {
  exerciseKey: string;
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
  technique: PlanItem["technique"] | null;
  load: PlanLoad | null;
  progression: Progression | null;
  notes: string | null;
}

export interface DraftDay {
  key: string;
  name: string;
  nameUk: string | null;
  weekday: number | null;
  notes: string | null;
  items: DraftItem[];
}

export interface DraftPlan {
  name: string;
  nameUk: string | null;
  goal: string | null;
  units: WeightUnit;
  lengthWeeks: number;
  daysPerWeek: number;
  weeks: SportPlan["weeks"];
  progression: Progression | null;
  notes: string | null;
  schemaVersion: number;
  days: DraftDay[];
}

const bounds = (r: PlanRange | undefined): [number | null, number | null] =>
  r === undefined ? [null, null] : typeof r === "number" ? [r, r] : [r.min, r.max];

export function convertProgression(
  p: PlanProgression | undefined,
  units: WeightUnit,
): Progression | null {
  if (!p) return null;
  switch (p.type) {
    case "double":
      return { type: "double", incrementG: toGrams(p.increment, units) };
    case "linear":
      return {
        type: "linear",
        incrementG: toGrams(p.increment, units),
        ...(p.every ? { every: p.every } : {}),
        ...(p.failAfter !== undefined ? { failAfter: p.failAfter } : {}),
        ...(p.deloadPercent !== undefined ? { deloadPercent: p.deloadPercent } : {}),
      };
    default:
      return { type: p.type };
  }
}

function convertLoad(l: PlanItem["load"], units: WeightUnit): PlanLoad | null {
  if (!l) return null;
  if (l.type === "weight") return { kind: "weight", loadG: toGrams(l.value, units) };
  if (l.type === "percent1rm") return { kind: "percent1rm", value: l.value };
  return { kind: "bodyweight" };
}

/**
 * План → чернетка. `keyOf(exerciseName)` дає ключ вправи після зіставлення. RPE на цьому етапі
 * вже переведено в RIR автовиправленнями; якщо ні — переводимо тут (RIR = 10 − RPE).
 */
export function planToDraft(plan: SportPlan, keyOf: (name: string) => string): DraftPlan {
  const units = plan.units;
  return {
    name: plan.name,
    nameUk: plan.nameUk ?? null,
    goal: plan.goal ?? null,
    units,
    lengthWeeks: plan.lengthWeeks,
    daysPerWeek: plan.daysPerWeek,
    weeks: plan.weeks,
    progression: convertProgression(plan.progression, units),
    notes: plan.notes ?? null,
    schemaVersion: 1,
    days: plan.days.map((d) => ({
      key: d.key,
      name: d.name,
      nameUk: d.nameUk ?? null,
      weekday: d.weekday ?? null,
      notes: d.notes ?? null,
      items: d.exercises.map((it) => {
        const [repsMin, repsMax] = bounds(it.reps);
        const [durationMinS, durationMaxS] = bounds(it.durationSec);
        let [rirMin, rirMax] = bounds(it.rir);
        if (it.rir === undefined && it.rpe !== undefined) {
          const [a, b] = bounds(it.rpe);
          rirMin = b === null ? null : Math.max(0, Math.round(10 - b));
          rirMax = a === null ? null : Math.max(0, Math.round(10 - a));
        }
        return {
          exerciseKey: keyOf(it.exercise),
          groupLabel: it.group ?? null,
          sets: it.sets,
          repsMin,
          repsMax,
          durationMinS,
          durationMaxS,
          rirMin,
          rirMax,
          restS: it.restSec ?? null,
          warmupSets: it.warmupSets ?? 0,
          technique: it.technique ?? null,
          load: convertLoad(it.load, units),
          progression: convertProgression(it.progression, units),
          notes: it.notes ?? null,
        };
      }),
    })),
  };
}

export interface PlanPreviewItem {
  exercise: string;
  exerciseUk: string | null;
  group: string | null;
  sets: number;
  reps: PlanRange | null;
  durationSec: PlanRange | null;
  rir: PlanRange | null;
  restSec: number | null;
}

export interface PlanPreview {
  name: string;
  nameUk: string | null;
  goal: string | null;
  units: WeightUnit;
  lengthWeeks: number;
  daysPerWeek: number;
  deloadWeeks: number[];
  weeks: SportPlan["weeks"];
  days: {
    key: string;
    name: string;
    nameUk: string | null;
    weekday: number | null;
    items: PlanPreviewItem[];
  }[];
  totals: { weeks: number; days: number; items: number; exercises: number; setsPerWeek: number };
}

/** Перегляд для екрана «Імпорт»: тижні, дні, вправи й підсумки. */
export function planPreview(plan: SportPlan): PlanPreview {
  const names = new Set<string>();
  let items = 0;
  let sets = 0;
  const days = plan.days.map((d) => ({
    key: d.key,
    name: d.name,
    nameUk: d.nameUk ?? null,
    weekday: d.weekday ?? null,
    items: d.exercises.map((it) => {
      names.add(it.exercise.trim().toLowerCase());
      items++;
      sets += it.sets;
      return {
        exercise: it.exercise,
        exerciseUk: it.exerciseUk ?? null,
        group: it.group ?? null,
        sets: it.sets,
        reps: it.reps ?? null,
        durationSec: it.durationSec ?? null,
        rir: it.rir ?? null,
        restSec: it.restSec ?? null,
      };
    }),
  }));
  return {
    name: plan.name,
    nameUk: plan.nameUk ?? null,
    goal: plan.goal ?? null,
    units: plan.units,
    lengthWeeks: plan.lengthWeeks,
    daysPerWeek: plan.daysPerWeek,
    deloadWeeks: plan.weeks.filter((w) => w.deload).map((w) => w.week),
    weeks: plan.weeks,
    days,
    totals: {
      weeks: plan.weeks.length,
      days: days.length,
      items,
      exercises: names.size,
      setsPerWeek: sets,
    },
  };
}
