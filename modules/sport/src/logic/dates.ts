// Календарні дати YYYY-MM-DD і пояси (без БД). Як у Finance: момент — мс UTC,
// день — `local_date` у поясі пристрою або LIFE_TZ.

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Часовий пояс пристрою (IANA). */
export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Календарна дата моменту `ms` у поясі `timeZone`. Невідомий пояс — RangeError. */
export function localDateOf(ms: number, timeZone: string): string {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  const parts = f.formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Чи це справжня дата YYYY-MM-DD (не 2026-02-30). */
export function isDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const utcOf = (s: string) => {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};

/** Дата, зсунута на `n` днів. */
export function addDays(date: string, n: number): string {
  return new Date(utcOf(date) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Різниця в днях `to − from`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / 86_400_000);
}

/** ISO-день тижня: 1 — понеділок … 7 — неділя. */
export function isoWeekday(date: string): number {
  const d = new Date(utcOf(date)).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Початок тижня дати; `weekStart` — 1 (пн) або 7 (нд). */
export function weekStartOf(date: string, weekStart: 1 | 7 = 1): string {
  const wd = isoWeekday(date);
  const back = weekStart === 1 ? wd - 1 : wd % 7;
  return addDays(date, -back);
}

/** 7 дат тижня, що містить `date`. */
export function weekDates(date: string, weekStart: 1 | 7 = 1): string[] {
  const start = weekStartOf(date, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
