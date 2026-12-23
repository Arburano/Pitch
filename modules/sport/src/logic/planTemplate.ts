// Збирання шаблону плану для ШІ: текст v1 + контекст користувача (docs/sport/plan-template.md,
// «Плейсхолдери»). Чиста логіка: команда `sport.plan.template` готує значення з історії.
// Приватність: сюди не потрапляють імʼя, вага тіла, обміри, фото, нотатки тренувань.

import type { PlanGoal } from "./planFormat";
import { PLAN_TEMPLATE_EN, PLAN_TEMPLATE_UK } from "./planTemplateText";

export type TemplateLang = "uk" | "en";

export const PLACEHOLDERS = [
  "goal",
  "daysPerWeek",
  "minutes",
  "weekdays",
  "equipment",
  "limits",
  "experience",
  "units",
  "bests",
  "lagging",
  "exerciseList",
  "today",
] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** Значення плейсхолдерів; `null`/порожнє — рядок контексту з ним прибирається. */
export type TemplateValues = Partial<Record<Placeholder, string | null>>;

export const templateText = (lang: TemplateLang) =>
  lang === "en" ? PLAN_TEMPLATE_EN : PLAN_TEMPLATE_UK;

/**
 * Підставляє значення. Рядок-пункт списку (`- …`), де хоч один плейсхолдер порожній, прибирається
 * цілком («Порожні необов'язкові рядки прибираються»); інші порожні плейсхолдери — порожній рядок.
 */
export function renderTemplate(lang: TemplateLang, values: TemplateValues): string {
  const filled = (k: string) => {
    const v = values[k as Placeholder];
    return v !== null && v !== undefined && v.trim() !== "";
  };
  return templateText(lang)
    .split("\n")
    .filter((line) => {
      if (!line.startsWith("- ")) return true;
      const keys = [...line.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? "");
      return keys.every(filled);
    })
    .map((line) => line.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k as Placeholder] ?? ""))
    .join("\n");
}

const GOAL_LABELS: Record<TemplateLang, Record<PlanGoal, string>> = {
  uk: {
    strength: "strength (сила)",
    hypertrophy: "hypertrophy (мʼязова маса)",
    general: "general (загальна форма)",
    endurance: "endurance (витривалість)",
  },
  en: {
    strength: "strength",
    hypertrophy: "hypertrophy (muscle size)",
    general: "general fitness",
    endurance: "endurance",
  },
};

export const goalLabel = (goal: PlanGoal, lang: TemplateLang) => GOAL_LABELS[lang][goal];

const WEEKDAY_NAMES: Record<TemplateLang, string[]> = {
  uk: ["пн", "вт", "ср", "чт", "пт", "сб", "нд"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

/** ISO-дні тижня → «пн, ср, пт»; порожньо — «будь-які». */
export function weekdaysLabel(days: readonly number[] | undefined, lang: TemplateLang): string {
  if (!days?.length) return lang === "uk" ? "будь-які" : "any";
  return [...new Set(days)]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAY_NAMES[lang][d - 1] ?? String(d))
    .join(", ");
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));

export interface BestLine {
  name: string;
  /** e1RM в одиницях користувача. */
  e1rm: number;
  load: number;
  reps: number;
  rir: number | null;
}

/** `Barbell Squat: 120 kg (100×6 @RIR2)` через «; ». */
export function bestsLabel(bests: readonly BestLine[], units: string): string {
  return bests
    .map((b) => {
      const rir = b.rir !== null ? ` @RIR${fmt(b.rir)}` : "";
      return `${b.name}: ${fmt(b.e1rm)} ${units} (${fmt(b.load)}×${b.reps}${rir})`;
    })
    .join("; ");
}

/** `calves 0, hamstrings 7, chest 16` — від найменшого. */
export function laggingLabel(perWeek: Readonly<Record<string, number>>): string {
  return Object.entries(perWeek)
    .map(([m, n]) => [m, Math.round(n * 2) / 2] as const)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .map(([m, n]) => `${m} ${fmt(n)}`)
    .join(", ");
}

/** Досвід з історії: тижнів з тренуваннями за рік і дата першого тренування. */
export function experienceLabel(
  weeksLastYear: number,
  firstDate: string | null,
  lang: TemplateLang,
): string | null {
  if (!firstDate) return null;
  return lang === "uk"
    ? `${weeksLastYear} тижн. з тренуваннями за останній рік; перше тренування в застосунку — ${firstDate}`
    : `${weeksLastYear} weeks with workouts in the last year; first workout in the app — ${firstDate}`;
}

export const templateFileName = (today: string) => `sport-plan-template-${today}.md`;
