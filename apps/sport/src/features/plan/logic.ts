// Чиста логіка екранів плану (8–15): форма пункту плану ↔ команда, зіставлення назв,
// фрагмент JSON з номерами рядків, контекст шаблону для ШІ. Без React — покрито тестами.

import {
  EQUIPMENT,
  type Equipment,
  findJsonBlock,
  fromGrams,
  type MappingChoice,
  type MappingEntry,
  MUSCLE_GROUPS,
  type MuscleGroup,
  normalizeText,
  PLAN_GOALS,
  type PlanGoal,
  type PlanItemView,
  type Progression,
  TECHNIQUES,
  toGrams,
  type WeightUnit,
} from "@study/sport-module";

// ── Пункт плану ──

export type Technique = (typeof TECHNIQUES)[number];
export type LoadKind = "none" | "weight" | "percent1rm" | "bodyweight";
/** `plan` — правило плану (у пункті null). */
export type RuleKind = "plan" | Progression["type"];

export interface ItemForm {
  sets: number;
  repsMin: number | null;
  repsMax: number | null;
  rirMin: number | null;
  rirMax: number | null;
  restS: number | null;
  warmupSets: number;
  technique: Technique;
  loadKind: LoadKind;
  /** Вага в одиницях користувача або % 1ПМ. */
  loadValue: number | null;
  rule: RuleKind;
  /** Крок у одиницях користувача (подвійна/лінійна); null — з налаштувань. */
  increment: number | null;
  notes: string;
}

export function itemToForm(item: PlanItemView, unit: WeightUnit): ItemForm {
  const load = item.load;
  const rule = item.progression;
  return {
    sets: item.sets,
    repsMin: item.repsMin,
    repsMax: item.repsMax,
    rirMin: item.rirMin,
    rirMax: item.rirMax,
    restS: item.restS,
    warmupSets: item.warmupSets,
    technique: (TECHNIQUES.find((x) => x === item.technique) ?? "normal") as Technique,
    loadKind: load?.kind ?? "none",
    loadValue:
      load?.kind === "weight"
        ? fromGrams(load.loadG, unit)
        : load?.kind === "percent1rm"
          ? load.value
          : null,
    rule: rule?.type ?? "plan",
    increment:
      rule && (rule.type === "double" || rule.type === "linear") && rule.incrementG
        ? fromGrams(rule.incrementG, unit)
        : null,
    notes: item.notes ?? "",
  };
}

export type FormProblem = "reps" | "rir" | "load" | "increment";

/** Помилка форми (null — можна зберегти). */
export function checkForm(f: ItemForm): FormProblem | null {
  if (f.repsMin !== null && f.repsMax !== null && f.repsMin > f.repsMax) return "reps";
  if (f.rirMin !== null && f.rirMax !== null && f.rirMin > f.rirMax) return "rir";
  if (f.loadKind === "weight" && (f.loadValue === null || f.loadValue < 0)) return "load";
  if (
    f.loadKind === "percent1rm" &&
    (f.loadValue === null || f.loadValue < 30 || f.loadValue > 100)
  )
    return "load";
  if (f.increment !== null && f.increment <= 0) return "increment";
  return null;
}

/** Поля `sport.plan.item.update` (без `id`) з форми. */
export function formToPatch(f: ItemForm, unit: WeightUnit) {
  const load =
    f.loadKind === "weight" && f.loadValue !== null
      ? { kind: "weight" as const, loadG: toGrams(f.loadValue, unit) }
      : f.loadKind === "percent1rm" && f.loadValue !== null
        ? { kind: "percent1rm" as const, value: f.loadValue }
        : f.loadKind === "bodyweight"
          ? { kind: "bodyweight" as const }
          : null;
  const incrementG = f.increment !== null ? toGrams(f.increment, unit) : undefined;
  const progression: Progression | null =
    f.rule === "plan"
      ? null
      : f.rule === "double" || f.rule === "linear"
        ? { type: f.rule, ...(incrementG ? { incrementG } : {}) }
        : { type: f.rule };
  return {
    sets: f.sets,
    repsMin: f.repsMin,
    repsMax: f.repsMax,
    rirMin: f.rirMin,
    rirMax: f.rirMax,
    restS: f.restS,
    warmupSets: f.warmupSets,
    technique: f.technique === "normal" ? null : f.technique,
    load,
    progression,
    notes: f.notes.trim() ? f.notes.trim().slice(0, 300) : null,
  };
}

/** Новий пункт із бібліотеки: 3 × 8–12, RIR 2, 1:30 (поправити — у шторці вправи). */
export const NEW_ITEM = {
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  rirMin: 2,
  rirMax: 2,
  restS: 90,
} as const;

// ── Зіставлення назв (екрани 14–15) ──

export type Choice =
  | { kind: "key"; key: string; name: string; nameUk: string | null; confidence: number | null }
  | { kind: "create"; primary: MuscleGroup[]; equipment: Equipment | null };

export type Choices = Record<string, Choice | null>;

export const mapKey = (name: string) => normalizeText(name);

/** Початкові рішення: точний і впевнений збіг — вправа; «create» — своя; решта — вибрати. */
export function initialChoices(entries: readonly MappingEntry[]): Choices {
  const out: Choices = {};
  for (const m of entries) {
    const k = mapKey(m.name);
    if ((m.status === "exact" || m.status === "auto") && m.best) {
      out[k] = {
        kind: "key",
        key: m.best.key,
        name: m.best.name,
        nameUk: m.best.nameUk,
        confidence: m.best.confidence,
      };
    } else out[k] = null;
  }
  return out;
}

/** Нові записи після повторної перевірки: збережені рішення лишаються. */
export function mergeChoices(entries: readonly MappingEntry[], prev: Choices): Choices {
  const base = initialChoices(entries);
  for (const k of Object.keys(base)) if (prev[k]) base[k] = prev[k];
  return base;
}

export function unresolved(entries: readonly MappingEntry[], choices: Choices): MappingEntry[] {
  return entries.filter((m) => !choices[mapKey(m.name)]);
}

/** `mapping` для `sport.plan.import`; невибрані назви з `create`-статусом — своя вправа. */
export function toMapping(
  entries: readonly MappingEntry[],
  choices: Choices,
): Record<string, MappingChoice> {
  const out: Record<string, MappingChoice> = {};
  for (const m of entries) {
    const c = choices[mapKey(m.name)];
    const name = m.name.slice(0, 80);
    if (!c) continue;
    if (c.kind === "key") out[name] = c.key;
    else
      out[name] = {
        create: {
          ...(c.primary.length ? { primary: c.primary } : {}),
          equipment: c.equipment,
        },
      };
  }
  return out;
}

// ── Фрагмент JSON навколо синтаксичної помилки (екран 13) ──

const LINE_RE = /(?:рядок|line)\s+(\d+)/i;
const COL_RE = /(?:стовпець|column)\s+(\d+)/i;

/** Номер стовпця з повідомлення синтаксичної помилки. */
export function errorColumn(message: string): number | null {
  const m = COL_RE.exec(message);
  return m?.[1] ? Number(m[1]) : null;
}

/** Номер рядка з повідомлення синтаксичної помилки (у блоці JSON). */
export function errorLine(message: string): number | null {
  const m = LINE_RE.exec(message);
  return m?.[1] ? Number(m[1]) : null;
}

export interface SnippetLine {
  n: number;
  text: string;
  error: boolean;
}

/** Скільки символів рядка показуємо (вузький екран): вікно навколо стовпця помилки. */
const SNIPPET_WIDTH = 60;

/**
 * До `radius` рядків до й після рядка з помилкою; довгі рядки обрізані вікном навколо
 * стовпця `column` («…» по краях), щоб помилку було видно без прокрутки. null — блоку JSON немає.
 */
export function errorSnippet(
  text: string,
  line: number,
  radius = 2,
  column: number | null = null,
): SnippetLine[] | null {
  const block = findJsonBlock(text);
  if (!block) return null;
  const lines = block.text.split("\n");
  const at = Math.min(Math.max(line, 1), lines.length);
  const from = Math.max(1, at - radius);
  const to = Math.min(lines.length, at + radius);
  const start = column !== null ? Math.max(0, column - 1 - SNIPPET_WIDTH / 2) : 0;
  // Сусідні рядки, коротші за початок вікна, показуємо з початку — щоб не були порожні.
  const cut = (s: string) => {
    const from = s.length > start ? start : 0;
    const part = s.slice(from, from + SNIPPET_WIDTH);
    return `${from > 0 ? "…" : ""}${part}${s.length > from + SNIPPET_WIDTH ? "…" : ""}`;
  };
  const out: SnippetLine[] = [];
  for (let n = from; n <= to; n++) {
    out.push({ n, text: cut(lines[n - 1] ?? ""), error: n === at });
  }
  return out;
}

// ── Шаблон для ШІ (екрани 11–12) ──

/** Обладнання для чипів кроку 1 (значення бібліотеки — шаблон фільтрує список вправ). */
export const TEMPLATE_EQUIPMENT: readonly Equipment[] = [
  "barbell",
  "dumbbell",
  "cable",
  "machine",
  "kettlebells",
  "bands",
  "e-z curl bar",
  "body only",
];

export interface TemplateContext {
  goal: PlanGoal;
  daysPerWeek: number;
  sessionMinutes: number;
  equipment: Equipment[];
  limitations: string;
  includeBests: boolean;
  includeLagging: boolean;
  /** 1 = Пн … 7 = Нд; порожньо — будь-які. */
  weekdays: number[];
}

export const DEFAULT_CONTEXT: TemplateContext = {
  goal: "hypertrophy",
  daysPerWeek: 3,
  sessionMinutes: 60,
  equipment: ["barbell", "dumbbell", "cable", "machine"],
  limitations: "",
  includeBests: true,
  includeLagging: true,
  weekdays: [],
};

const clampInt = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Збережений контекст (localStorage) з перевіркою кожного поля. */
export function parseContext(raw: string | null): TemplateContext {
  let v: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      v = parsed as Record<string, unknown>;
  } catch {
    // Зіпсований запис — значення за замовчуванням.
  }
  const d = DEFAULT_CONTEXT;
  const list = (x: unknown) => (Array.isArray(x) ? x : null);
  return {
    goal: PLAN_GOALS.find((g) => g === v.goal) ?? d.goal,
    daysPerWeek: clampInt(v.daysPerWeek, 1, 7, d.daysPerWeek),
    sessionMinutes: clampInt(v.sessionMinutes, 15, 240, d.sessionMinutes),
    equipment:
      list(v.equipment)?.filter((e): e is Equipment =>
        (EQUIPMENT as readonly unknown[]).includes(e),
      ) ?? d.equipment,
    limitations: typeof v.limitations === "string" ? v.limitations.slice(0, 500) : d.limitations,
    includeBests: typeof v.includeBests === "boolean" ? v.includeBests : d.includeBests,
    includeLagging: typeof v.includeLagging === "boolean" ? v.includeLagging : d.includeLagging,
    weekdays: [
      ...new Set(
        list(v.weekdays)?.filter(
          (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 7,
        ) ?? [],
      ),
    ].sort(),
  };
}

/** Вхід `sport.plan.template`. Дні тижня — лише якщо їх стільки ж, скільки тренувань. */
export function templateInput(c: TemplateContext, language: "uk" | "en") {
  return {
    goal: c.goal,
    daysPerWeek: c.daysPerWeek,
    sessionMinutes: c.sessionMinutes,
    equipment: c.equipment,
    limitations: c.limitations,
    includeBests: c.includeBests,
    includeLagging: c.includeLagging,
    ...(c.weekdays.length === c.daysPerWeek ? { weekdays: c.weekdays } : {}),
    language,
  };
}

export interface MdLine {
  text: string;
  /** Значення контексту (після «: ») — акцентом. */
  value: string | null;
}

/** Рядки markdown для перегляду: у розділі «Мій контекст» значення виділені. */
export function markdownLines(md: string): MdLine[] {
  let inContext = false;
  return md.split("\n").map((line) => {
    if (line.startsWith("## ")) inContext = /контекст|context/i.test(line);
    const at = line.indexOf(": ");
    if (inContext && line.startsWith("- ") && at > 0) {
      return { text: line.slice(0, at + 2), value: line.slice(at + 2) };
    }
    return { text: line, value: null };
  });
}

export const isMuscle = (m: string): m is MuscleGroup =>
  (MUSCLE_GROUPS as readonly string[]).includes(m);
