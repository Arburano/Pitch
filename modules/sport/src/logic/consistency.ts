// Регулярність: тиждень «виконано», якщо зроблено ≥ 75 % запланованих днів; серія — тижні
// поспіль. Тиждень без плану (planned = 0) нейтральний: не рахується й не рве серію.
// Поточний (ще не завершений) тиждень серію не рве, але й додає її лише виконаним.

import { addDays, weekStartOf } from "./dates";

export const CONSISTENCY_RATIO = 0.75;

export type WeekStatus = "done" | "missed" | "neutral" | "in_progress";

export interface WeekInput {
  /** Перший день тижня YYYY-MM-DD. */
  weekStart: string;
  planned: number;
  done: number;
}

export interface WeekResult extends WeekInput {
  status: WeekStatus;
}

/** Чи виконано тиждень: `done ≥ 75 % × planned` (planned > 0). */
export function isWeekDone(planned: number, done: number): boolean {
  return planned > 0 && done >= planned * CONSISTENCY_RATIO;
}

export interface ConsistencyResult {
  weeks: WeekResult[];
  /** Виконані тижні поспіль, що закінчуються останнім завершеним (або поточним виконаним). */
  streak: number;
  bestStreak: number;
  doneWeeks: number;
  /** Тижні з планом (без поточного незавершеного). */
  plannedWeeks: number;
}

/**
 * Статуси тижнів (за зростанням `weekStart`) і серії. `currentWeekStart` — тиждень, що
 * триває: він `in_progress`, поки не виконаний.
 */
export function consistency(
  weeks: readonly WeekInput[],
  currentWeekStart?: string,
): ConsistencyResult {
  const sorted = [...weeks].sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1));
  const out: WeekResult[] = [];
  let run = 0;
  let best = 0;
  let doneWeeks = 0;
  let plannedWeeks = 0;
  for (const w of sorted) {
    let status: WeekStatus;
    if (isWeekDone(w.planned, w.done)) status = "done";
    else if (w.weekStart === currentWeekStart) status = "in_progress";
    else if (w.planned <= 0) status = "neutral";
    else status = "missed";
    if (status === "done") {
      run++;
      doneWeeks++;
    } else if (status === "missed") run = 0;
    if (status === "done" || status === "missed") plannedWeeks++;
    best = Math.max(best, run);
    out.push({ ...w, status });
  }
  return { weeks: out, streak: run, bestStreak: best, doneWeeks, plannedWeeks };
}

/**
 * Тижні від `from` до `to` (дати, включно) з кількістю зроблених тренувань (унікальні
 * дні з `doneDates`) і запланованих днів `plannedPerWeek` (число або функція від тижня).
 */
export function bucketWeeks(
  doneDates: readonly string[],
  from: string,
  to: string,
  plannedPerWeek: number | ((weekStart: string) => number),
  weekStart: 1 | 7 = 1,
): WeekInput[] {
  const counts = new Map<string, Set<string>>();
  for (const d of doneDates) {
    const ws = weekStartOf(d, weekStart);
    const set = counts.get(ws) ?? new Set<string>();
    set.add(d);
    counts.set(ws, set);
  }
  const out: WeekInput[] = [];
  const last = weekStartOf(to, weekStart);
  for (let ws = weekStartOf(from, weekStart); ws <= last; ws = addDays(ws, 7)) {
    const planned = typeof plannedPerWeek === "number" ? plannedPerWeek : plannedPerWeek(ws);
    out.push({ weekStart: ws, planned, done: counts.get(ws)?.size ?? 0 });
  }
  return out;
}
