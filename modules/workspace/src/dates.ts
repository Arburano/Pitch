import { WorkspaceError } from "./errors";

/** Календарна дата YYYY-MM-DD. */
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Час HH:MM (24 год). */
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Часовий пояс пристрою (IANA). */
export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = wallFormatters.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      throw new WorkspaceError("invalid", `Unknown time zone ${timeZone}`);
    }
    wallFormatters.set(timeZone, f);
  }
  return f;
}

/** Перевіряє IANA-пояс; кидає `invalid`, якщо невідомий. */
export function assertTimeZone(timeZone: string): string {
  wallFormatter(timeZone);
  return timeZone;
}

/** Зсув поясу в мс у момент `ms`: (настінний час як UTC) − ms. */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = wallFormatter(timeZone).formatToParts(new Date(ms));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const wall = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return wall - (ms - (((ms % 1000) + 1000) % 1000));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Настінні дата й час моменту `ms` у поясі `timeZone`. */
export function wallOf(ms: number, timeZone: string): { date: string; time: string } {
  const w = new Date(ms + zoneOffset(ms, timeZone));
  return {
    date: `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`,
    time: `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`,
  };
}

/** Календарна дата (YYYY-MM-DD) моменту `ms` у поясі `timeZone`. */
export const localDateOf = (ms: number, timeZone: string) => wallOf(ms, timeZone).date;

/**
 * Настінний час `date` + `time` (HH:MM, типово 00:00) у поясі → мс UTC.
 * Неіснуючий час (перехід DST вперед) зсувається за переходом, як у календарях.
 */
export function zonedToUtc(date: string, time: string | null, timeZone: string): number {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = (time ?? "00:00").split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - zoneOffset(guess, timeZone);
  return guess - zoneOffset(first, timeZone);
}

const toUtcDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUtcDate = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Чи існує календарна дата (2026-02-30 — ні). */
export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return d <= daysInMonth(y, m);
}

export function makeDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function addDays(date: string, n: number): string {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtcDate(d);
}

/** Різниця в днях b − a. */
export const daysBetween = (a: string, b: string) =>
  Math.round((toUtcDate(b).getTime() - toUtcDate(a).getTime()) / 86_400_000);

/** День тижня: 0 = понеділок … 6 = неділя. */
export const weekdayOf = (date: string) => (toUtcDate(date).getUTCDay() + 6) % 7;

/** Понеділок тижня, що містить `date`. */
export const startOfWeek = (date: string) => addDays(date, -weekdayOf(date));

/**
 * Через `n` місяців у день `day` (типово — день `date`); якщо такого дня немає,
 * останній день місяця (31 січ + 1 → 28/29 лют).
 */
export function addMonths(date: string, n: number, day?: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(day ?? d, daysInMonth(ny, nm));
  return `${ny}-${pad(nm)}-${pad(nd)}`;
}

/** Межі періоду, що містить `date`: день, тиждень (пн–нд) або календарний місяць. */
export function periodOf(
  period: "day" | "week" | "month",
  date: string,
): { from: string; to: string } {
  if (period === "day") return { from: date, to: date };
  if (period === "week") {
    const from = startOfWeek(date);
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = date.split("-").map(Number) as [number, number];
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(daysInMonth(y, m))}` };
}

/** Усі дати від `from` до `to` включно. */
export function datesIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
