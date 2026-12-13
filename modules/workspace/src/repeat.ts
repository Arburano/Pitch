import { addDays, addMonths, daysBetween, startOfWeek, weekdayOf } from "./dates";
import { WorkspaceError } from "./errors";

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Підтримувана підмножина RRULE: `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL=n`, `BYDAY=MO,TU,…`
 * (лише для WEEKLY) і `BYMONTHDAY=n` (лише MONTHLY: «якорний» день, щоб 31 січ → 28 лют →
 * 31 бер). Решта — `WorkspaceError("unsupported_repeat")`.
 */
export interface RepeatRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY";
  interval: number;
  byDay: Weekday[];
  byMonthDay: number | null;
}

const unsupported = (rule: string, why: string) =>
  new WorkspaceError("unsupported_repeat", `Unsupported repeat rule "${rule}": ${why}`);

export function parseRepeat(rule: string): RepeatRule {
  const body = rule.trim().replace(/^RRULE:/i, "");
  if (!body) throw unsupported(rule, "empty");
  const parts = new Map<string, string>();
  for (const part of body.split(";")) {
    if (!part) continue;
    const [k, v, extra] = part.split("=");
    if (!k || v === undefined || extra !== undefined || !v)
      throw unsupported(rule, `bad "${part}"`);
    const key = k.trim().toUpperCase();
    if (parts.has(key)) throw unsupported(rule, `duplicate ${key}`);
    parts.set(key, v.trim().toUpperCase());
  }
  for (const key of parts.keys()) {
    if (!["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY"].includes(key)) {
      throw unsupported(rule, `${key} is not supported`);
    }
  }
  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") {
    throw unsupported(rule, "FREQ must be DAILY, WEEKLY or MONTHLY");
  }
  const rawInterval = parts.get("INTERVAL") ?? "1";
  if (!/^\d{1,3}$/.test(rawInterval) || Number(rawInterval) < 1) {
    throw unsupported(rule, "INTERVAL must be 1–999");
  }
  const byDay: Weekday[] = [];
  const rawByDay = parts.get("BYDAY");
  if (rawByDay !== undefined) {
    if (freq !== "WEEKLY") throw unsupported(rule, "BYDAY is only supported with FREQ=WEEKLY");
    for (const d of rawByDay.split(",")) {
      if (!(WEEKDAYS as readonly string[]).includes(d)) throw unsupported(rule, `BYDAY ${d}`);
      if (!byDay.includes(d as Weekday)) byDay.push(d as Weekday);
    }
    byDay.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
  }
  let byMonthDay: number | null = null;
  const rawMonthDay = parts.get("BYMONTHDAY");
  if (rawMonthDay !== undefined) {
    if (freq !== "MONTHLY") throw unsupported(rule, "BYMONTHDAY needs FREQ=MONTHLY");
    if (!/^\d{1,2}$/.test(rawMonthDay) || Number(rawMonthDay) < 1 || Number(rawMonthDay) > 31) {
      throw unsupported(rule, "BYMONTHDAY must be 1–31");
    }
    byMonthDay = Number(rawMonthDay);
  }
  return { freq, interval: Number(rawInterval), byDay, byMonthDay };
}

/** Канонічний рядок правила (FREQ;INTERVAL;BYDAY;BYMONTHDAY; INTERVAL=1 опускається). */
export function formatRepeat(r: RepeatRule): string {
  const parts = [`FREQ=${r.freq}`];
  if (r.interval !== 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byDay.length) parts.push(`BYDAY=${r.byDay.join(",")}`);
  if (r.byMonthDay !== null) parts.push(`BYMONTHDAY=${r.byMonthDay}`);
  return parts.join(";");
}

/** Перевіряє й нормалізує правило; null/порожній рядок → null. */
export function normalizeRepeat(rule: string | null | undefined): string | null {
  if (rule === null || rule === undefined || !rule.trim()) return null;
  return formatRepeat(parseRepeat(rule));
}

/** Наступна дата за правилом строго після `date` (без урахування «сьогодні»). */
export function nextByRule(date: string, rule: RepeatRule): string {
  switch (rule.freq) {
    case "DAILY":
      return addDays(date, rule.interval);
    case "MONTHLY": {
      if (rule.byMonthDay !== null) {
        // Перший такий день строго після `date`: ще в цьому місяці, якщо він попереду.
        const same = addMonths(date, 0, rule.byMonthDay);
        if (same > date) return same;
      }
      return addMonths(date, rule.interval, rule.byMonthDay ?? undefined);
    }
    case "WEEKLY": {
      if (!rule.byDay.length) return addDays(date, 7 * rule.interval);
      const days = rule.byDay.map((d) => WEEKDAYS.indexOf(d));
      const week0 = startOfWeek(date);
      for (let i = 1; i <= 7 * rule.interval + 7; i++) {
        const d = addDays(date, i);
        const weeks = daysBetween(week0, startOfWeek(d)) / 7;
        if (weeks % rule.interval === 0 && days.includes(weekdayOf(d))) return d;
      }
      /* c8 ignore next */
      throw new Error("unreachable");
    }
  }
}

/**
 * Дата наступного повтору: від `due` за правилом, доки не стане пізніше `today`
 * (прострочену щоденну задачу не треба «відмічати» за кожен пропущений день).
 */
export function nextOccurrence(due: string, rule: string | RepeatRule, today: string): string {
  const r = typeof rule === "string" ? parseRepeat(rule) : rule;
  let d = nextByRule(due, r);
  for (let guard = 0; d <= today && guard < 10_000; guard++) d = nextByRule(d, r);
  return d;
}

/**
 * Правило для наступного екземпляра: MONTHLY без BYMONTHDAY із днем > 28 отримує
 * BYMONTHDAY, щоб 31 січ → 28 лют → 31 бер, а не 28 бер.
 */
export function anchoredRule(rule: string, due: string): string {
  const r = parseRepeat(rule);
  const day = Number(due.slice(8, 10));
  if (r.freq === "MONTHLY" && r.byMonthDay === null && day > 28) {
    return formatRepeat({ ...r, byMonthDay: day });
  }
  return formatRepeat(r);
}
