// «Що сьогодні»: день активного плану й тиждень блоку (з розвантаженням).
// Режими: якщо в усіх днів плану є `weekday` — розклад за днями тижня; інакше — ротація
// за порядком (`ord`): наступний після останнього зробленого чи пропущеного дня.

import { addDays, daysBetween, isoWeekday, weekDates, weekStartOf } from "./dates";
import type { WeekSpec } from "./progression";

export interface ScheduleDay {
  id: string;
  ord: number;
  /** 1 (пн) … 7 (нд); null — без привʼязки. */
  weekday: number | null;
}

export type HistoryStatus = "active" | "done" | "abandoned" | "skipped";

export interface ScheduleHistory {
  dayId: string | null;
  localDate: string;
  status: HistoryStatus;
}

export interface BlockWeek {
  /** Тиждень блоку 1…lengthWeeks. */
  week: number;
  /** Номер повтору блоку, з 1. */
  cycle: number;
  spec: WeekSpec;
}

/**
 * Тиждень блоку для дати: календарні тижні від тижня `startDate` (за `weekStart`), по колу
 * `lengthWeeks`; дата до старту — тиждень 1. Опис тижня — з `weeks` (немає — порожній).
 */
export function blockWeek(
  startDate: string | null,
  date: string,
  lengthWeeks: number,
  weeks: readonly WeekSpec[],
  weekStart: 1 | 7 = 1,
): BlockWeek {
  const len = Math.max(1, lengthWeeks);
  const elapsed = startDate
    ? Math.max(0, daysBetween(weekStartOf(startDate, weekStart), weekStartOf(date, weekStart)) / 7)
    : 0;
  const week = (elapsed % len) + 1;
  const spec = weeks.find((w) => w.week === week) ?? { week };
  return { week, cycle: Math.floor(elapsed / len) + 1, spec };
}

export type TodayStatus = "train" | "rest" | "done";
export type StripState = "done" | "skipped" | "missed" | "today" | "planned" | "rest";

export interface TodayPlan {
  mode: "weekday" | "rotation";
  status: TodayStatus;
  /** День до тренування сьогодні (status = train). */
  dayId: string | null;
  /** Наступний день після сьогоднішнього. */
  next: { dayId: string; date: string | null } | null;
  /** Дні цього тижня, які вже минули без тренування (можна зробити сьогодні). */
  missed: string[];
  strip: { date: string; dayIds: string[]; state: StripState }[];
}

const handled = (h: ScheduleHistory) => h.status === "done" || h.status === "skipped";

/** День і стан на `today` для активного плану. */
export function resolveToday(
  days: readonly ScheduleDay[],
  history: readonly ScheduleHistory[],
  today: string,
  weekStart: 1 | 7 = 1,
): TodayPlan {
  const sorted = [...days].sort((a, b) => a.ord - b.ord);
  const week = weekDates(today, weekStart);
  const inWeek = history.filter((h) => h.localDate >= (week[0] as string) && h.localDate <= today);
  const onDate = (d: string) => history.filter((h) => h.localDate === d);
  const stateOf = (date: string, planned: boolean): StripState => {
    const hs = onDate(date);
    if (hs.some((h) => h.status === "done")) return "done";
    if (hs.some((h) => h.status === "skipped")) return "skipped";
    if (date === today) return "today";
    if (date < today) return planned ? "missed" : "rest";
    return planned ? "planned" : "rest";
  };

  const weekdayMode = sorted.length > 0 && sorted.every((d) => d.weekday !== null);
  if (!weekdayMode) {
    const last = [...history]
      .filter((h) => handled(h) && h.dayId !== null && sorted.some((d) => d.id === h.dayId))
      .sort((a, b) => (a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0))
      .pop();
    const idx = last ? sorted.findIndex((d) => d.id === last.dayId) : -1;
    const nextDay = sorted.length > 0 ? sorted[(idx + 1) % sorted.length] : undefined;
    const doneToday = onDate(today).some((h) => h.status === "done");
    return {
      mode: "rotation",
      status: !nextDay ? "rest" : doneToday ? "done" : "train",
      dayId: nextDay && !doneToday ? nextDay.id : null,
      next: nextDay ? { dayId: nextDay.id, date: null } : null,
      missed: [],
      strip: week.map((date) => ({ date, dayIds: [], state: stateOf(date, false) })),
    };
  }

  const handledThisWeek = new Set(
    inWeek.filter((h) => handled(h) && h.dayId).map((h) => h.dayId as string),
  );
  const daysOn = (date: string) => sorted.filter((d) => d.weekday === isoWeekday(date));
  const todays = daysOn(today);
  const pending = todays.find((d) => !handledThisWeek.has(d.id));
  const status: TodayStatus = pending ? "train" : todays.length > 0 ? "done" : "rest";
  const missed = week
    .filter((d) => d < today)
    .flatMap((d) => daysOn(d))
    .filter((d) => !handledThisWeek.has(d.id))
    .map((d) => d.id);
  let next: TodayPlan["next"] = null;
  for (let i = 1; i <= 7 && !next; i++) {
    const date = addDays(today, i);
    const d = daysOn(date)[0];
    if (d) next = { dayId: d.id, date };
  }
  return {
    mode: "weekday",
    status,
    dayId: pending?.id ?? null,
    next,
    missed,
    strip: week.map((date) => {
      const ids = daysOn(date).map((d) => d.id);
      // Минулий день, зроблений в інший день тижня, — не «пропущено».
      const planned = date < today ? ids.some((id) => !handledThisWeek.has(id)) : ids.length > 0;
      return { date, dayIds: ids, state: stateOf(date, planned) };
    }),
  };
}
