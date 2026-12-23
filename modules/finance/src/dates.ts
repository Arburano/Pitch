import { FinanceError } from "./errors";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    } catch {
      throw new FinanceError("invalid", `Unknown time zone ${timeZone}`);
    }
    formatters.set(timeZone, f);
  }
  return f;
}

/** Часовий пояс пристрою (IANA). */
export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Календарна дата (YYYY-MM-DD) моменту `ms` у часовому поясі `timeZone`. */
export function localDateOf(ms: number, timeZone: string): string {
  const parts = formatter(timeZone).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Зсув місяця YYYY-MM на `delta` (може бути від'ємним). */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Місяці від `from` до `to` включно (YYYY-MM), за зростанням. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** День тижня дати YYYY-MM-DD: 0 — понеділок … 6 — неділя. */
export function weekdayOf(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (d + 6) % 7;
}

export const dayOf = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

/** Зсув поясу в мс у момент `ms`: (настінний час як UTC) − ms. */
function zoneOffset(ms: number, timeZone: string): number {
  let f = wallFormatters.get(timeZone);
  if (!f) {
    formatter(timeZone); // перевіряє пояс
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
    wallFormatters.set(timeZone, f);
  }
  const parts = f.formatToParts(new Date(ms));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const wall = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return wall - (ms - (((ms % 1000) + 1000) % 1000));
}

/** Настінний час у поясі `timeZone` → мс UTC (для неіснуючого часу DST — зсув до переходу). */
export function zonedToUtc(
  wall: { y: number; mo: number; d: number; h?: number; mi?: number; s?: number; ms?: number },
  timeZone: string,
): number {
  const guess = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h ?? 0, wall.mi ?? 0, wall.s ?? 0);
  const first = guess - zoneOffset(guess, timeZone);
  return guess - zoneOffset(first, timeZone) + (wall.ms ?? 0);
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?$/;
const OFFSET_DT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$/i;

/**
 * Момент операції з вводу: epoch мс; ISO зі зсувом/Z — як є; дата-час без зсуву — настінний
 * час у `timeZone`; лише дата — ця дата дослівно як `localDate` (момент — 12:00 цього дня).
 */
export function parseWhen(v: string | number, timeZone: string): { ms: number; localDate: string } {
  const bad = () => new FinanceError("invalid", `Bad date-time "${v}"`);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw bad();
    return { ms: v, localDate: localDateOf(v, timeZone) };
  }
  const s = v.trim();
  const date = DATE_ONLY.exec(s);
  if (date) {
    if (!DATE_RE.test(s)) throw bad();
    const [, y, mo, d] = date.map(Number) as [number, number, number, number];
    if (d > daysInMonth(s.slice(0, 7))) throw bad();
    return { ms: zonedToUtc({ y, mo, d, h: 12 }, timeZone), localDate: s };
  }
  const local = LOCAL_DT.exec(s);
  if (local) {
    const [, y, mo, d, h, mi, sec, frac] = local;
    const day = `${y}-${mo}-${d}`;
    if (!DATE_RE.test(day) || Number(d) > daysInMonth(day.slice(0, 7))) throw bad();
    if (Number(h) > 23 || Number(mi) > 59 || Number(sec ?? 0) > 59) throw bad();
    const ms = zonedToUtc(
      {
        y: Number(y),
        mo: Number(mo),
        d: Number(d),
        h: Number(h),
        mi: Number(mi),
        s: Number(sec ?? 0),
        ms: Number((frac ?? "").padEnd(3, "0")),
      },
      timeZone,
    );
    return { ms, localDate: localDateOf(ms, timeZone) };
  }
  if (OFFSET_DT.test(s)) {
    const ms = Date.parse(s);
    if (!Number.isFinite(ms)) throw bad();
    return { ms, localDate: localDateOf(ms, timeZone) };
  }
  throw bad();
}

/** Дата YYYY-MM-DD, зсунута на `n` календарних днів (може бути від'ємним). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Різниця в днях `to − from` між датами YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/**
 * Зсув дати на `n` місяців із притисканням до кінця місяця: 31 січня + 1 → 28/29 лютого,
 * 29 лютого + 12 → 28 лютого невисокосного року. `anchorDay` — бажаний день (типово — день `date`).
 */
export function addMonthsClamped(date: string, n: number, anchorDay?: number): string {
  const month = addMonths(date.slice(0, 7), n);
  const day = Math.min(anchorDay ?? Number(date.slice(8, 10)), daysInMonth(month));
  return dayOf(month, day);
}
