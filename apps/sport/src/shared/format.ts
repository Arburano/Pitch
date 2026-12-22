// Форматування чисел, ваг і дат Sport. Вага зберігається в цілих грамах, показується в
// одиницях налаштувань: «82,5» (uk) / «82.5» (en), без зайвих нулів.

import { fromGrams, type WeightUnit } from "@study/sport-module";
import type { Locale } from "../i18n";

const tag = (locale: Locale) => (locale === "uk" ? "uk-UA" : "en-GB");

/** Сьогоднішня дата YYYY-MM-DD у поясі пристрою. */
export function todayLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Число з до `max` знаків після коми в локалі. */
export function num(value: number, locale: Locale, max = 2): string {
  return new Intl.NumberFormat(tag(locale), {
    maximumFractionDigits: max,
    useGrouping: false,
  }).format(value);
}

/** Вага в одиницях без підпису: 82 500 г → «82,5». */
export function weight(g: number | null | undefined, unit: WeightUnit, locale: Locale): string {
  if (g === null || g === undefined) return "–";
  return num(fromGrams(g, unit), locale);
}

/** Обсяг (г·повт) у тоннах (кг) або тисячах lb: 7 900 000 → «7,9». */
export function tonnage(volume: number, unit: WeightUnit, locale: Locale): string {
  const v = fromGrams(volume, unit) / 1000;
  return num(v, locale, v >= 100 ? 0 : 1);
}

/** «2:30» з секунд (від’ємне → 0:00). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** Хвилини тривалості з мс (округлено). */
export const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));

/** «24:13» — тривалість у хвилинах і секундах (або «1:04:13»). */
export function elapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const dateOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};

/** «Понеділок, 15 грудня». */
export function longDate(iso: string, locale: Locale): string {
  const s = new Intl.DateTimeFormat(tag(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(dateOf(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** «Сб, 13 груд». */
export function shortDate(iso: string, locale: Locale): string {
  const s = new Intl.DateTimeFormat(tag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(dateOf(iso))
    .replace(".", "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** «Пн» — короткий день тижня. */
export function weekdayShort(iso: string, locale: Locale): string {
  const s = new Intl.DateTimeFormat(tag(locale), { weekday: "short", timeZone: "UTC" }).format(
    dateOf(iso),
  );
  return (s.charAt(0).toUpperCase() + s.slice(1)).replace(".", "");
}

/** Назва дня тижня за ISO-номером 1…7 («Пн»). */
export function weekdayName(n: number, locale: Locale): string {
  // 2024-01-01 — понеділок.
  return weekdayShort(`2024-01-0${n}`, locale);
}

/** Повна назва дня тижня за ISO-номером («понеділок»). */
export function weekdayFull(n: number, locale: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { weekday: "long", timeZone: "UTC" }).format(
    dateOf(`2024-01-0${n}`),
  );
}

/** «17:40» — локальний час моменту. */
export function timeOf(ms: number, locale: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );
}

/** Ціль повторів: «6–8», «8» або «–». */
export function repsRange(min: number | null, max: number | null): string {
  if (min === null && max === null) return "–";
  if (min === null || max === null || min === max) return String(min ?? max);
  return `${min}–${max}`;
}

/** «27 лип» — день і місяць без дня тижня. */
export function dayMonth(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { day: "numeric", month: "short", timeZone: "UTC" })
    .format(dateOf(iso))
    .replace(".", "");
}

/** «вер» — короткий місяць для осей графіків. */
export function monthShort(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(tag(locale), { month: "short", timeZone: "UTC" })
    .format(dateOf(iso))
    .replace(".", "");
}

/** «Грудень» (або «Грудень 2025», якщо рік не поточний) — заголовок групи за місяцем. */
export function monthTitle(iso: string, locale: Locale, currentYear: string): string {
  const s = new Intl.DateTimeFormat(tag(locale), {
    month: "long",
    ...(iso.slice(0, 4) !== currentYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(dateOf(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Велика літера на початку (назви мʼязів у словнику — з малої). */
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
