import { formatMoney } from "@study/finance-module";
import {
  addDays,
  daysBetween,
  deviceTimeZone,
  localDateOf,
  parseRepeat,
  type RepeatRule,
  startOfWeek,
  WEEKDAYS,
  type Weekday,
} from "@study/workspace-module";
import type { Locale, TFunction } from "../i18n";

/** Сьогоднішня дата (YYYY-MM-DD) у поясі пристрою. */
export const todayLocal = (now: number = Date.now()) => localDateOf(now, deviceTimeZone());

/** Гроші — завжди в локалі Finance, незалежно від мови інтерфейсу. */
export const money = (minor: number, currency: string) =>
  formatMoney(minor, currency, { locale: "uk-UA", trimZeroFraction: true });

const tags: Record<Locale, string> = { uk: "uk-UA", en: "en-GB" };

/** YYYY-MM-DD → Date опівдні UTC (форматування без зсувів поясу). */
const asDate = (date: string) => new Date(`${date}T12:00:00Z`);

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
const stripDots = (s: string) => s.replace(/\./g, "");

/** «Пн», «Вт» … — короткий день тижня з великої літери. */
export function weekdayShort(date: string, locale: Locale): string {
  return capitalize(
    stripDots(
      new Intl.DateTimeFormat(tags[locale], { weekday: "short", timeZone: "UTC" }).format(
        asDate(date),
      ),
    ),
  );
}

/** «Неділя, 13 грудня» / «Sunday, 13 December». */
export function longDate(date: string, locale: Locale): string {
  return capitalize(
    new Intl.DateTimeFormat(tags[locale], {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(asDate(date)),
  );
}

/** «13 груд» / «13 Dec» — день і короткий місяць. */
export function dayMonth(date: string, locale: Locale): string {
  return stripDots(
    new Intl.DateTimeFormat(tags[locale], {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(asDate(date)),
  );
}

/** «7–13 груд» — діапазон дат одного або двох місяців. */
export function rangeLabel(from: string, to: string, locale: Locale): string {
  if (from === to) return dayMonth(from, locale);
  if (from.slice(0, 7) === to.slice(0, 7)) {
    return `${Number(from.slice(8))}–${dayMonth(to, locale)}`;
  }
  return `${dayMonth(from, locale)} – ${dayMonth(to, locale)}`;
}

/** «Грудень 2026». */
export function monthLabel(date: string, locale: Locale): string {
  return capitalize(
    new Intl.DateTimeFormat(tags[locale], {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(asDate(date)),
  );
}

/**
 * Дата задачі для рядка: «Сьогодні», «Завтра», «Учора», у межах тижня — «Пн, 14»,
 * далі — «14 січ». Час (якщо є) додається через « · ».
 */
export function dueLabel(
  date: string,
  time: string | null,
  today: string,
  locale: Locale,
  t: TFunction,
): string {
  const diff = daysBetween(today, date);
  let day: string;
  if (diff === 0) day = t("date.today");
  else if (diff === 1) day = t("date.tomorrow");
  else if (diff === -1) day = t("date.yesterday");
  else if (Math.abs(diff) < 7) day = `${weekdayShort(date, locale)}, ${Number(date.slice(8))}`;
  else day = dayMonth(date, locale);
  return time ? `${day} · ${time}` : day;
}

/** «Сьогодні, 13 груд» — поле дати в задачі. */
export function dateFieldLabel(date: string, today: string, locale: Locale, t: TFunction): string {
  const diff = daysBetween(today, date);
  const rel =
    diff === 0
      ? t("date.today")
      : diff === 1
        ? t("date.tomorrow")
        : diff === -1
          ? t("date.yesterday")
          : weekdayShort(date, locale);
  return `${rel}, ${dayMonth(date, locale)}`;
}

/** Пн–нд тижня, що містить `date`. */
export function weekOf(date: string): string[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Нагадування: 0 → «У час події», 30 → «За 30 хв», 60 → «За 1 год», 1440 → «За 1 день». */
export function reminderLabel(minutes: number, t: TFunction): string {
  if (minutes === 0) return t("rem.atTime");
  if (minutes === 1440) return t("rem.day");
  if (minutes % 1440 === 0) return t("rem.days", { n: minutes / 1440 });
  if (minutes % 60 === 0) return t("rem.hours", { n: minutes / 60 });
  return t("rem.minutes", { n: minutes });
}

export type RepeatPreset = "none" | "daily" | "weekly" | "monthly" | "custom";

/** Пресет UI для правила: простий DAILY/WEEKLY/MONTHLY без інтервалу й днів — пресет, решта — «своє». */
export function repeatPreset(rule: string | null): RepeatPreset {
  if (!rule) return "none";
  let r: RepeatRule;
  try {
    r = parseRepeat(rule);
  } catch {
    return "custom";
  }
  if (r.interval !== 1 || r.byDay.length) return "custom";
  if (r.freq === "DAILY") return "daily";
  if (r.freq === "WEEKLY") return "weekly";
  return "monthly";
}

/** Короткий підпис правила: «Щодня», «Щотижня: Пн, Ср», «Кожні 2 тижні». */
export function repeatLabel(rule: string, locale: Locale, t: TFunction): string {
  let r: RepeatRule;
  try {
    r = parseRepeat(rule);
  } catch {
    return t("repeat.custom");
  }
  const unit =
    r.freq === "DAILY"
      ? r.interval === 1
        ? t("repeat.daily")
        : t("repeat.everyDays", { n: r.interval })
      : r.freq === "WEEKLY"
        ? r.interval === 1
          ? t("repeat.weekly")
          : t("repeat.everyWeeks", { n: r.interval })
        : r.interval === 1
          ? t("repeat.monthly")
          : t("repeat.everyMonths", { n: r.interval });
  if (!r.byDay.length) return unit;
  return `${unit}: ${r.byDay.map((d) => weekdayName(d, locale)).join(", ")}`;
}

/** Будь-який понеділок, щоб отримати назву дня тижня через Intl. */
const MONDAY = "2026-12-14";

/** MO → «Пн». */
export function weekdayName(d: Weekday, locale: Locale): string {
  return weekdayShort(addDays(MONDAY, WEEKDAYS.indexOf(d)), locale);
}

/** Правило «щотижня в ці дні» з інтервалом. */
export function weeklyRule(days: readonly Weekday[], interval = 1): string | null {
  if (!days.length) return null;
  const sorted = [...days].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
  return [
    "FREQ=WEEKLY",
    ...(interval > 1 ? [`INTERVAL=${interval}`] : []),
    `BYDAY=${sorted.join(",")}`,
  ].join(";");
}

/** Дні тижня правила WEEKLY (для редактора «Своє»). */
export function ruleWeekdays(rule: string | null): Weekday[] {
  if (!rule) return [];
  try {
    const r = parseRepeat(rule);
    return r.freq === "WEEKLY" ? r.byDay : [];
  } catch {
    return [];
  }
}

/** Відсоток 0–100 (ціле) або null. */
export const percent = (part: number, total: number) =>
  total > 0 ? Math.round((part / total) * 100) : null;

/** Момент (мс) → «09:05» у поясі пристрою, 24-годинний формат. */
export function clockTime(ms: number, locale: Locale): string {
  return new Intl.DateTimeFormat(tags[locale], {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
}

/** Поточний місцевий час «HH:MM» (поле «Початок» ручного запису). */
export function nowTime(now: number = Date.now()): string {
  const d = new Date(now);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
