import { type Change, daysInMonth, exponentOf, formatMoney } from "@study/finance-module";

/** Гроші й відсотки показуємо в локалі Finance (uk-UA) незалежно від мови інтерфейсу. */
export const MONEY_LOCALE = "uk-UA";

export type UiLocale = "uk" | "en";
const dateLocale = (l: UiLocale) => (l === "en" ? "en-GB" : "uk-UA");

/** `3 640 ₴` (uk-UA, символ після суми) — ціле без копійок, інакше `125,50 ₴`. */
export function money(minor: number, currency: string, sign: "auto" | "always" = "auto"): string {
  return formatMoney(minor, currency, {
    locale: MONEY_LOCALE,
    trimZeroFraction: true,
    signDisplay: sign === "always" ? "exceptZero" : "auto",
  });
}

/** Витрата завжди з мінусом: `−28 520 ₴` (типографський мінус). */
export function expenseMoney(minor: number, currency: string): string {
  return money(-Math.abs(minor), currency).replace("-", "−");
}

/** Відсоток зміни з одним знаком і знаком: `+14,6%`. Без float: pctBp — ціле (1460 = 14,60%). */
export function percent(change: Change): string | null {
  if (change.pctBp === null || change.pct === null) return null;
  const tenths = change.pct * 10;
  const abs = Math.abs(Math.round(tenths));
  const body = `${Math.floor(abs / 10).toLocaleString(MONEY_LOCALE)},${abs % 10}%`;
  if (abs === 0) return `0,0%`;
  return `${tenths < 0 ? "−" : "+"}${body}`;
}

/** `+3 640 ₴ · +14,6%` — зміна до попереднього місяця. */
export function changeLine(change: Change, currency: string): string {
  const m = money(change.deltaMinor, currency, "always").replace("-", "−");
  const p = percent(change);
  return p ? `${m} · ${p}` : m;
}

const [YEAR, MONTH] = [0, 1];

function monthDate(month: string, day = 1): Date {
  const parts = month.split("-").map(Number);
  return new Date(Date.UTC(parts[YEAR] ?? 1970, (parts[MONTH] ?? 1) - 1, day, 12));
}

/** «грудень 2026» / «December 2026». */
export function monthTitle(month: string, locale: UiLocale, withYear = true): string {
  const s = new Intl.DateTimeFormat(dateLocale(locale), {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(monthDate(month));
  return s.replace(/\s*р\.$/, "");
}

/** Назва місяця в родовому відмінку для «до 12 дня листопада»; англійською — «November». */
export function monthGenitive(month: string, locale: UiLocale): string {
  if (locale === "en") return monthTitle(month, "en", false);
  const s = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" })
    .format(monthDate(month, 15))
    .replace(/^\d+\s*/, "");
  return s;
}

/** Зсув місяця YYYY-MM на `delta`. */
export function shiftMonth(month: string, delta: number): string {
  const d = monthDate(month);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Порівняння неповного місяця — «до N дня …», повного — «до …». */
export function compareParams(prevMonth: string, uptoDay: number) {
  return { full: uptoDay >= daysInMonth(prevMonth), day: uptoDay };
}

/** Заголовок дня: «Сьогодні · 12 груд» / «Чт · 10 груд». */
export function dayHeading(
  date: string,
  today: string,
  locale: UiLocale,
  words: { today: string; yesterday: string },
): { lead: string; date: string } {
  const d = new Date(`${date}T12:00:00Z`);
  const short = new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(d)
    .replace(/\.$/, "");
  const y = new Date(`${today}T12:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  const yesterday = y.toISOString().slice(0, 10);
  const lead =
    date === today
      ? words.today
      : date === yesterday
        ? words.yesterday
        : capitalize(
            new Intl.DateTimeFormat(dateLocale(locale), { weekday: "short", timeZone: "UTC" })
              .format(d)
              .replace(/\.$/, ""),
          );
  return { lead, date: short };
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** Сьогоднішня дата YYYY-MM-DD у поясі пристрою. */
export function todayLocal(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Короткий місяць для осей: «груд» / «Dec». */
export function monthShort(month: string, locale: UiLocale): string {
  return new Intl.DateTimeFormat(dateLocale(locale), { month: "short", timeZone: "UTC" })
    .format(monthDate(month))
    .replace(/\.$/, "");
}

/** Базисні пункти → ціле число відсотків для підпису: 3412 → «34%». */
export function bpPercent(bp: number): string {
  return `${Math.round(bp / 100).toLocaleString(MONEY_LOCALE)}%`;
}

/** Дата «12 груд» / «12 Dec» з YYYY-MM-DD. */
export function dayShort(date: string, locale: UiLocale): string {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(/\.$/, "");
}

/** Сума, урізана вниз до цілих одиниць: денний ліміт «≈ 1 200 ₴», а не «1 200,17 ₴». */
export function wholeMoney(minor: number, currency: string): string {
  const unit = 10 ** exponentOf(currency);
  return money(minor - (((minor % unit) + unit) % unit), currency);
}
