// Правила прогресії й підказка ваги наступного тренування. docs/sport/PLAN.md «Правила
// прогресії». Вхід — історія вправи (сесії від найновішої), ціль пункту плану й тиждень блоку.
// Ваги — цілі грами; округлення до дисків/кроку робить `round` (типово — без змін).

import { type E1rmFormula, e1rm, loadForTarget } from "./e1rm";

/** Збережена прогресія (`progression_json`): крок — цілі грами. */
export type Progression =
  | { type: "double"; incrementG?: number }
  | {
      type: "linear";
      incrementG?: number;
      every?: "session" | "week";
      failAfter?: number;
      deloadPercent?: number;
    }
  | { type: "rir" }
  | { type: "none" };

/** Тиждень блоку (`weeks_json`), як у форматі lifeos.sport-plan. */
export interface WeekSpec {
  week: number;
  label?: string;
  deload?: boolean;
  setsFactor?: number;
  loadFactor?: number;
  rirDelta?: number;
}

/** Стартова вага пункту плану (`load_json`). */
export type PlanLoad =
  | { kind: "weight"; loadG: number }
  | { kind: "percent1rm"; value: number }
  | { kind: "bodyweight" };

export interface ItemTarget {
  sets: number;
  repsMin: number | null;
  repsMax: number | null;
  rirMin?: number | null;
  rirMax?: number | null;
}

export interface SessionSet {
  loadG: number | null;
  reps: number | null;
  rir?: number | null;
}

export interface SessionResult {
  workoutId: string;
  /** Ключ тижня (напр. дата початку тижня) — для `linear.every: "week"`. */
  weekKey?: string;
  /** Сесія в розвантажувальному тижні: не впливає на прогресію. */
  deload?: boolean;
  /** Лише робочі підходи цієї вправи. */
  sets: readonly SessionSet[];
}

export type SuggestReason =
  /** Вага з плану: перший раз — кг/lb; % від 1ПМ — щоразу, коли відомий e1RM. */
  | "plan_load"
  /** Перший раз без ваги в плані: «підберіть робочу вагу». */
  | "pick_load"
  /** Вправа з вагою тіла без історії. */
  | "bodyweight"
  /** Ціль досягнута — крок ваги. */
  | "increase"
  /** Тримати вагу, ціль — більше повторів / виконати ціль. */
  | "hold"
  /** `linear.every: "week"`: ціль досягнута, крок — з нового тижня. */
  | "wait_week"
  /** `linear`: `failAfter` невдач поспіль — вага × (1 − deloadPercent). */
  | "fail_deload"
  /** `rir`: вага з e1RM під ціль повторів і RIR. */
  | "rir_e1rm"
  /** `none`: остання вага. */
  | "repeat"
  /** Розвантажувальний тиждень: прогресія на паузі, множники тижня. */
  | "deload_week";

export interface Suggestion {
  loadG: number | null;
  sets: number;
  /** Ціль повторів на підхід. */
  reps: number | null;
  repsMin: number | null;
  repsMax: number | null;
  /** Ціль RIR (з `rirDelta` тижня). */
  rir: number | null;
  reason: SuggestReason;
  /** Остання робоча вага (верхній підхід останньої сесії не в розвантаженні). */
  lastLoadG: number | null;
  bodyweight: boolean;
}

export interface SuggestInput {
  rule: Progression;
  /** Крок, коли правило не задає свій (`incrementG` вправи або налаштувань). */
  incrementG: number;
  target: ItemTarget;
  /** Сесії цієї вправи, від найновішої. */
  sessions: readonly SessionResult[];
  week?: WeekSpec | null;
  currentWeekKey?: string;
  planLoad?: PlanLoad | null;
  /** Найкращий свіжий e1RM, г (для `load: percent1rm`). */
  e1rmG?: number | null;
  formula?: E1rmFormula;
  round?: (g: number) => number;
}

export const DEFAULT_FAIL_AFTER = 3;
export const DEFAULT_DELOAD_PERCENT = 10;
/** Множники тижня з `deload: true` без власних: половина підходів, 90 % ваги. */
export const DEFAULT_DELOAD_SETS_FACTOR = 0.5;
export const DEFAULT_DELOAD_LOAD_FACTOR = 0.9;

/** Ціль RIR пункту: нижня межа діапазону (або верхня, якщо нижньої немає). */
export function targetRir(t: ItemTarget): number | null {
  return t.rirMin ?? t.rirMax ?? null;
}

/** Верхній (найважчий) робочий підхід сесії, г. */
export function topLoadG(sets: readonly SessionSet[]): number | null {
  let top: number | null = null;
  for (const s of sets) if (s.loadG !== null && (top === null || s.loadG > top)) top = s.loadG;
  return top;
}

const rirOk = (s: SessionSet, target: number | null) =>
  target === null || s.rir === null || s.rir === undefined || s.rir >= target;

/**
 * Чи досягнуто ціль сесії: не менше `sets` робочих підходів, кожен — з повторами ≥ `reps`
 * і RIR ≥ цілі (RIR не записано — вважаємо досягнутим).
 */
export function sessionMet(
  s: SessionResult,
  sets: number,
  reps: number | null,
  rir: number | null,
): boolean {
  if (reps === null || s.sets.length < sets) return false;
  return s.sets.every((x) => (x.reps ?? 0) >= reps && rirOk(x, rir));
}

/** Скільки сесій поспіль (від найновішої) з тією самою верхньою вагою не досягли цілі. */
export function consecutiveFailures(
  sessions: readonly SessionResult[],
  sets: number,
  reps: number | null,
  rir: number | null,
): number {
  const first = sessions[0];
  if (!first) return 0;
  const load = topLoadG(first.sets);
  let n = 0;
  for (const s of sessions) {
    if (topLoadG(s.sets) !== load || sessionMet(s, sets, reps, rir)) break;
    n++;
  }
  return n;
}

/** Ціль повторів «більше, ніж минулого разу»: мінімум минулої сесії + 1 у межах діапазону. */
function nextReps(last: SessionResult, t: ItemTarget): number | null {
  const lo = t.repsMin ?? t.repsMax;
  const hi = t.repsMax ?? t.repsMin;
  if (lo === null || hi === null) return null;
  const done = last.sets.map((s) => s.reps ?? 0);
  const worst = done.length > 0 ? Math.min(...done) : lo - 1;
  return Math.min(hi, Math.max(lo, worst + 1));
}

/** Підказка ваги, повторів, підходів і RIR на наступне тренування вправи. */
export function suggestNext(input: SuggestInput): Suggestion {
  const { rule, target } = input;
  const formula = input.formula ?? "epley";
  const round = input.round ?? ((g: number) => g);
  const week = input.week ?? null;
  const deloadWeek = week?.deload === true;
  const rirDelta = week?.rirDelta ?? 0;
  const baseRir = targetRir(target);
  const rir = baseRir === null ? null : Math.max(0, baseRir + rirDelta);
  const setsFactor = week?.setsFactor ?? (deloadWeek ? DEFAULT_DELOAD_SETS_FACTOR : 1);
  const loadFactor = week?.loadFactor ?? (deloadWeek ? DEFAULT_DELOAD_LOAD_FACTOR : 1);
  const sets = Math.max(1, Math.round(target.sets * setsFactor));
  const repsMin = target.repsMin ?? target.repsMax ?? null;
  const repsMax = target.repsMax ?? target.repsMin ?? null;
  const history = input.sessions.filter((s) => !s.deload && s.sets.length > 0);
  const last = history[0];
  const lastLoadG = last ? topLoadG(last.sets) : null;
  const scale = (g: number | null) => (g === null ? null : round(Math.round(g * loadFactor)));
  const out = (
    loadG: number | null,
    reps: number | null,
    reason: SuggestReason,
    bodyweight = false,
  ): Suggestion => ({
    loadG,
    sets,
    reps,
    repsMin,
    repsMax,
    rir,
    reason: deloadWeek ? "deload_week" : reason,
    lastLoadG,
    bodyweight,
  });

  const plan = input.planLoad ?? null;
  // % від 1ПМ у плані задає вагу щоразу (з найкращого свіжого e1RM), а не лише першого разу.
  if (plan?.kind === "percent1rm" && input.e1rmG) {
    return out(scale((input.e1rmG * plan.value) / 100), repsMin, "plan_load");
  }
  if (!last) {
    if (plan?.kind === "weight") return out(scale(plan.loadG), repsMin, "plan_load");
    if (plan?.kind === "bodyweight") return out(null, repsMin, "bodyweight", true);
    return out(null, repsMin, "pick_load");
  }

  const bodyweight = input.planLoad?.kind === "bodyweight";
  if (deloadWeek) return out(scale(lastLoadG), repsMin, "deload_week", bodyweight);

  const inc = (r: { incrementG?: number }) => r.incrementG ?? input.incrementG;
  const plus = (g: number | null, step: number) => (g === null ? null : round(g + step));
  const keep = (g: number | null) => (g === null ? null : round(g));

  switch (rule.type) {
    case "double": {
      if (sessionMet(last, target.sets, repsMax, baseRir)) {
        return out(plus(lastLoadG, inc(rule)), repsMin, "increase", bodyweight);
      }
      return out(keep(lastLoadG), nextReps(last, target), "hold", bodyweight);
    }
    case "linear": {
      if (sessionMet(last, target.sets, repsMin, baseRir)) {
        const sameWeek =
          rule.every === "week" &&
          input.currentWeekKey !== undefined &&
          last.weekKey === input.currentWeekKey;
        if (sameWeek) return out(keep(lastLoadG), repsMin, "wait_week", bodyweight);
        return out(plus(lastLoadG, inc(rule)), repsMin, "increase", bodyweight);
      }
      const fails = consecutiveFailures(history, target.sets, repsMin, baseRir);
      if (fails >= (rule.failAfter ?? DEFAULT_FAIL_AFTER) && lastLoadG !== null) {
        const pct = rule.deloadPercent ?? DEFAULT_DELOAD_PERCENT;
        return out(round(Math.round(lastLoadG * (1 - pct / 100))), repsMin, "fail_deload");
      }
      return out(keep(lastLoadG), repsMin, "hold", bodyweight);
    }
    case "rir": {
      let best: number | null = null;
      for (const s of last.sets) {
        const v = e1rm(s.loadG, s.reps, s.rir, formula);
        if (v !== null && (best === null || v > best)) best = v;
      }
      const reps = repsMax;
      const w =
        best !== null && reps !== null ? loadForTarget(best, reps, rir ?? 0, formula) : null;
      if (w === null) return out(keep(lastLoadG), reps, "repeat", bodyweight);
      return out(round(w), reps, "rir_e1rm", bodyweight);
    }
    case "none":
      return out(keep(lastLoadG), nextReps(last, target), "repeat", bodyweight);
  }
}

export interface WarmupSet {
  loadG: number;
  reps: number;
  percent: number;
}

/** Відсотки розминки: 1 → 60 %; n ≥ 2 → рівномірно від 40 до 80 % (3 → 40/60/80). */
export function warmupPercents(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [60];
  return Array.from({ length: count }, (_, i) => Math.round(40 + (40 * i) / (count - 1)));
}

/** Розминкові підходи до робочої ваги: ≤ 45 % × 8, ≤ 65 % × 5, вище × 3 (40/60/80 % → 8/5/3). */
export function warmupSets(
  workG: number,
  count: number,
  round: (g: number) => number = (g) => g,
): WarmupSet[] {
  return warmupPercents(count).map((percent) => ({
    percent,
    loadG: round(Math.round((workG * percent) / 100)),
    reps: percent <= 45 ? 8 : percent <= 65 ? 5 : 3,
  }));
}
