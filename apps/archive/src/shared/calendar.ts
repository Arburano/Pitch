/** Чиста логіка календаря «Вхідних» і графіка активності. Дні — локальні, `YYYY-MM-DD`. */

const pad = (n: number) => String(n).padStart(2, "0");

export const dayKeyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function parseDay(key: string): { y: number; m: number; d: number } {
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
  return { y, m, d };
}

/** Локальний день миті; `tz` — IANA-зона (у тестах), без неї — зона пристрою. */
export function localDay(at: Date | string, tz?: string): string {
  const date = typeof at === "string" ? new Date(at) : at;
  if (!tz) return dayKeyOf(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Календарна різниця днів (a - b) за полями y/m/d, без залежності від довжини доби. */
export function dayDiff(a: string, b: string): number {
  const x = parseDay(a);
  const y = parseDay(b);
  return Math.round((Date.UTC(x.y, x.m - 1, x.d) - Date.UTC(y.y, y.m - 1, y.d)) / 86_400_000);
}

export function addDays(key: string, n: number): string {
  const { y, m, d } = parseDay(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return dayKeyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export const monthOf = (key: string) => key.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const { y, m } = parseDay(`${month}-01`);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}

/** Перший день тижня локалі: 0 = неділя, 1 = понеділок. */
export function firstWeekdayOf(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = l.getWeekInfo?.() ?? l.weekInfo;
    if (info) return info.firstDay % 7;
  } catch {
    // невідома локаль — запасний варіант нижче
  }
  return locale.startsWith("en") ? 0 : 1;
}

export interface CalendarGrid {
  leading: number;
  daysInMonth: number;
  monthTotal: number;
  nonZeroDays: Record<string, number>;
}

export function calendarGrid(
  year: number,
  month: number,
  firstWeekday: number,
  countsByDay: Record<string, number>,
): CalendarGrid {
  const weekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const leading = (((weekday - firstWeekday) % 7) + 7) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const nonZeroDays: Record<string, number> = {};
  let monthTotal = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const key = dayKeyOf(year, month, d);
    const n = countsByDay[key] ?? 0;
    if (n > 0) {
      nonZeroDays[key] = n;
      monthTotal += n;
    }
  }
  return { leading, daysInMonth, monthTotal, nonZeroDays };
}

/** Місяць, на якому відкривається календар: вибраний день, інакше сьогодні. */
export function initialMonth(today: string, selected: string | null): string {
  return monthOf(selected ?? today);
}

/** Межі навігації: найстаріший запис (або поточний місяць) і поточний місяць. */
export function monthBounds(countsKeys: string[], today: string): { first: string; last: string } {
  const last = monthOf(today);
  const sorted = [...countsKeys].sort();
  const first = sorted[0] ? monthOf(sorted[0]) : last;
  return { first, last };
}

export const canGoBack = (view: string, first: string) => view > first;
export const canGoForward = (view: string, last: string) => view < last;

export type BarColor = "white" | "graphite" | "ash";

export interface ActivityBars {
  counts: number[];
  total: number;
  maxY: number;
  zeroBarHeight: number;
  firstDate: string;
  lastDate: string;
  lastBarColor: BarColor;
  zeroBarColor: BarColor;
  nonZeroBarColor: BarColor;
}

export function activityBars(
  today: string,
  days: number,
  createdAt: (Date | string)[],
  tz?: string,
): ActivityBars {
  const counts = new Array<number>(days).fill(0);
  for (const c of createdAt) {
    const diff = dayDiff(today, localDay(c, tz));
    if (diff >= 0 && diff < days) counts[days - 1 - diff] = (counts[days - 1 - diff] ?? 0) + 1;
  }
  const maxY = Math.max(1, ...counts);
  return {
    counts,
    total: counts.reduce((a, b) => a + b, 0),
    maxY,
    zeroBarHeight: maxY * 0.04,
    firstDate: addDays(today, -(days - 1)),
    lastDate: today,
    lastBarColor: "white",
    zeroBarColor: "graphite",
    nonZeroBarColor: "ash",
  };
}

/** Кількість записів по локальних днях. */
export function countsByDay(createdAt: (Date | string)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of createdAt) {
    const k = localDay(c);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Наступний день із записами, рухаючись кроком `delta` (±1, ±7); `null`, якщо за межами місяців. */
export function nextEnabledDay(
  counts: Record<string, number>,
  from: string,
  delta: number,
  first: string,
  last: string,
): string | null {
  let key = addDays(from, delta);
  while (monthOf(key) >= first && monthOf(key) <= last) {
    if ((counts[key] ?? 0) > 0) return key;
    key = addDays(key, delta);
  }
  return null;
}

/** Перший (`end = false`) або останній день із записами у місяці. */
export function edgeEnabledDay(
  counts: Record<string, number>,
  month: string,
  end: boolean,
): string | null {
  const keys = Object.keys(counts)
    .filter((k) => monthOf(k) === month && (counts[k] ?? 0) > 0)
    .sort();
  return (end ? keys[keys.length - 1] : keys[0]) ?? null;
}
