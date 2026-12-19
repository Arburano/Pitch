// Чиста логіка сесії: рядки підходів (розминка, робочі, дроп-сети) з підказки й уже записаних
// підходів, блоки суперсетів, порядок кола, таймер відпочинку з часом закінчення.

import type { SetView, TodayItem } from "@study/sport-module";

export type RowKind = "warmup" | "work" | "drop";

export interface SessionRow {
  /** Стабільний ключ рядка в межах тренування: `<itemId>:<kind>:<n>`. */
  key: string;
  itemId: string;
  exerciseKey: string;
  kind: RowKind;
  /** Номер серед рядків того самого виду, з 1. */
  n: number;
  /** Минулого разу (робочі підходи): вага й повтори, г. */
  prev: { loadG: number | null; reps: number | null } | null;
  loadG: number | null;
  reps: number | null;
  rir: number | null;
  /** Записаний підхід (null — ще ні). */
  logged: SetView | null;
}

export interface Extras {
  /** Додані користувачем робочі підходи. */
  work: number;
  /** Додані дроп-сети. */
  drop: number;
}

/** Дроп-сети пункту з технікою `dropset` (вага −30 %, −55 %). */
export const DROP_FACTORS = [0.7, 0.45] as const;

const roundDown = (g: number, step: number) => Math.max(step, Math.floor(g / step) * step);

/**
 * Рядки пункту: розминка з підказки (лише якщо ще нічого не записано робочого), робочі підходи
 * `suggestion.sets` (+ додані), дроп-сети. Записані підходи займають рядки свого виду за порядком;
 * зайві записані — окремими рядками в кінці.
 */
export function buildRows(
  item: TodayItem,
  logged: readonly SetView[],
  extras: Extras = { work: 0, drop: 0 },
  opts: { stepG?: number; exerciseKey?: string } = {},
): SessionRow[] {
  const s = item.suggestion;
  const exerciseKey = opts.exerciseKey ?? item.exerciseKey;
  const swapped = exerciseKey !== item.exerciseKey;
  const step = opts.stepG ?? 2_500;
  const mine = logged.filter((l) => l.planItemId === item.id);
  const byKind = (k: RowKind) =>
    mine.filter((l) => l.kind === k || (k === "work" && l.kind === "amrap"));
  const rows: SessionRow[] = [];
  const push = (
    kind: RowKind,
    n: number,
    v: Pick<SessionRow, "loadG" | "reps" | "rir" | "prev">,
    log: SetView | null,
  ) =>
    rows.push({
      key: `${item.id}:${kind}:${n}`,
      itemId: item.id,
      exerciseKey: log?.exerciseKey ?? exerciseKey,
      kind,
      n,
      ...(log ? { loadG: log.loadG, reps: log.reps, rir: log.rir, prev: v.prev } : v),
      logged: log,
    });

  const warmLogged = byKind("warmup");
  const warmPlan = swapped ? [] : s.warmups;
  const warmCount = Math.max(warmPlan.length, warmLogged.length);
  for (let i = 0; i < warmCount; i++) {
    const w = warmPlan[i];
    push(
      "warmup",
      i + 1,
      { loadG: w?.loadG ?? null, reps: w?.reps ?? null, rir: null, prev: null },
      warmLogged[i] ?? null,
    );
  }

  const workLogged = byKind("work");
  const last = swapped ? [] : (s.last?.sets ?? []);
  const plannedWork = Math.max(1, s.sets) + extras.work;
  const workCount = Math.max(plannedWork, workLogged.length);
  const baseLoad = swapped ? null : (s.loadG ?? s.lastLoadG);
  const baseReps = s.reps ?? s.repsMax ?? s.repsMin;
  for (let i = 0; i < workCount; i++) {
    const p = last[i] ?? null;
    // Після записаного підходу наступний бере його вагу й повтори (не губити правку).
    const before = workLogged[i - 1];
    push(
      "work",
      i + 1,
      {
        loadG: before?.loadG ?? baseLoad ?? p?.loadG ?? null,
        reps: before?.reps ?? baseReps ?? p?.reps ?? null,
        rir: s.rir,
        prev: p ? { loadG: p.loadG, reps: p.reps } : null,
      },
      workLogged[i] ?? null,
    );
  }

  const dropLogged = byKind("drop");
  const plannedDrops = (item.technique === "dropset" ? DROP_FACTORS.length : 0) + extras.drop;
  const dropCount = Math.max(plannedDrops, dropLogged.length);
  const topLoad = workLogged.at(-1)?.loadG ?? baseLoad;
  for (let i = 0; i < dropCount; i++) {
    const f = DROP_FACTORS[Math.min(i, DROP_FACTORS.length - 1)] ?? 0.7;
    const prevDrop = dropLogged[i - 1]?.loadG;
    const from = prevDrop ?? topLoad;
    const factor = prevDrop ? 0.7 : f;
    push(
      "drop",
      i + 1,
      {
        loadG: from !== null && from !== undefined ? roundDown(from * factor, step) : null,
        reps: null,
        rir: 0,
        prev: null,
      },
      dropLogged[i] ?? null,
    );
  }
  return rows;
}

export interface Block {
  /** Буква суперсету або null — окрема вправа. */
  label: string | null;
  items: TodayItem[];
}

/** Сусідні пункти з однаковим `groupLabel` — один блок (суперсет). */
export function blocksOf(items: readonly TodayItem[]): Block[] {
  const out: Block[] = [];
  for (const it of items) {
    const prev = out.at(-1);
    if (it.groupLabel && prev?.label === it.groupLabel) prev.items.push(it);
    else out.push({ label: it.groupLabel ?? null, items: [it] });
  }
  return out;
}

/**
 * Порядок виконання рядків блоку: окрема вправа — як є; суперсет — розминки, потім коло
 * A1-1, A2-1, A1-2, A2-2 …, потім дроп-сети.
 */
export function blockOrder(rowsPerItem: readonly SessionRow[][]): SessionRow[] {
  if (rowsPerItem.length === 1) return [...(rowsPerItem[0] ?? [])];
  const out: SessionRow[] = [];
  for (const rows of rowsPerItem) out.push(...rows.filter((r) => r.kind === "warmup"));
  const work = rowsPerItem.map((rows) => rows.filter((r) => r.kind === "work"));
  const rounds = Math.max(0, ...work.map((w) => w.length));
  for (let i = 0; i < rounds; i++) for (const w of work) if (w[i]) out.push(w[i] as SessionRow);
  for (const rows of rowsPerItem) out.push(...rows.filter((r) => r.kind === "drop"));
  return out;
}

/** Перший незаписаний рядок у порядку виконання (null — блок зроблено). */
export const nextPending = (ordered: readonly SessionRow[]) =>
  ordered.find((r) => r.logged === null) ?? null;

/**
 * Чи потрібен відпочинок після рядка `done` (щойно записаного): у суперсеті — лише після
 * останньої вправи кола; після розминки й між дроп-сетами — ні.
 */
export function restAfter(ordered: readonly SessionRow[], done: SessionRow): boolean {
  if (done.kind === "warmup") return false;
  const i = ordered.findIndex((r) => r.key === done.key);
  const next = ordered.slice(i + 1).find((r) => r.logged === null && r.key !== done.key);
  if (!next) return true;
  if (next.kind === "drop") return false;
  if (done.kind === "drop") return true;
  return next.itemId === ordered.find((r) => r.kind === "work")?.itemId;
}

// ── Таймер відпочинку ──

export interface RestTimer {
  workoutId: string;
  /** Коли закінчиться, мс UTC (переживає перезавантаження і сон екрана). */
  endAt: number;
  /** Повна тривалість, с (для кільця). */
  totalS: number;
}

export const REST_KEY = "sport.rest";

export function startRest(workoutId: string, seconds: number, now: number): RestTimer {
  const s = Math.max(0, Math.round(seconds));
  return { workoutId, endAt: now + s * 1000, totalS: s };
}

/** ±15 с: кінець зсувається, кільце розтягується, але не коротше залишку. */
export function adjustRest(t: RestTimer, deltaS: number, now: number): RestTimer {
  const endAt = Math.max(now, t.endAt + deltaS * 1000);
  const left = Math.ceil((endAt - now) / 1000);
  return { ...t, endAt, totalS: Math.max(left, t.totalS + deltaS, 1) };
}

/** Залишок, с (не більше повної тривалості: тікер `now` може відставати на секунду). */
export const restLeftS = (t: RestTimer, now: number) =>
  Math.min(t.totalS, Math.max(0, Math.ceil((t.endAt - now) / 1000)));

export function parseRest(raw: string | null): RestTimer | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<RestTimer>;
    if (
      typeof v.workoutId === "string" &&
      typeof v.endAt === "number" &&
      typeof v.totalS === "number"
    ) {
      return { workoutId: v.workoutId, endAt: v.endAt, totalS: v.totalS };
    }
  } catch {
    // Битий запис — таймера немає.
  }
  return null;
}

/** Крок степера ваги: крок вправи/правила або 2,5 кг. */
export const stepOf = (item: TodayItem | undefined) => item?.suggestion.incrementG ?? 2_500;

/** RIR-кнопки: 0…3 і «4+». */
export const RIR_CHOICES = [0, 1, 2, 3, 4] as const;
