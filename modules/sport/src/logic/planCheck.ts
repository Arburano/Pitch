// Перевірка відповіді ШІ: пошук JSON → строгий розбір → автовиправлення → zod-схема →
// семантика понад схему. Повідомлення — з JSON-шляхом, українською або англійською;
// «Помилки для ШІ» — готовий текст для того самого чату (docs/sport/plan-template.md).

import type { z } from "zod";
import { applyPlanFixes, type PlanFix } from "./planFixes";
import { type SportPlan, sportPlanSchema } from "./planFormat";
import {
  findJsonBlock,
  formatPath,
  type JsonBlockSource,
  JsonSyntaxError,
  parseJsonStrict,
} from "./planJson";

export type PlanLang = "uk" | "en";

export interface PlanIssue {
  path: string;
  code: string;
  message: string;
}

export interface PlanCheckResult {
  /** Без помилок (після автовиправлень). */
  ok: boolean;
  /** Чи знайшли JSON у тексті. */
  found: boolean;
  source: JsonBlockSource | null;
  fixes: PlanFix[];
  errors: PlanIssue[];
  warnings: PlanIssue[];
  /** Текст «Помилки для ШІ» (null — помилок немає). */
  messageForAi: string | null;
  /** План після виправлень, якщо помилок немає. */
  plan: SportPlan | null;
}

type PathPart = string | number;
type Params = Record<string, string | number>;

const UK: Record<string, string> = {
  no_json: "не знайшов JSON у відповіді — поверни план одним блоком ```json",
  unexpected_end: "JSON обірвано (рядок {line}) — відповідь неповна",
  trailing_comma: "зайва кома перед закриттям списку чи обʼєкта (рядок {line}, стовпець {col})",
  unexpected_token: "неочікуваний символ «{found}» (рядок {line}, стовпець {col})",
  bad_string: "зламаний рядок: перенос або невідома екранізація (рядок {line}, стовпець {col})",
  bad_number: "зламане число (рядок {line}, стовпець {col})",
  comment: "коментарі в JSON заборонені (рядок {line}, стовпець {col})",
  missing: "немає обовʼязкового поля",
  type: "{got}; потрібне {expected}",
  range: '{got}; потрібне число або { "min": {min}, "max": {max} }',
  unknown_key: "зайве поле — прибери його",
  too_small: "{got} менше за мінімум {min}",
  too_small_exclusive: "{got} — має бути більше за {min}",
  too_big: "{got} більше за максимум {max}",
  string_short: "{got} — щонайменше {min} символів",
  string_long: "рядок довший за {max} символів",
  array_short: "{n} записів, потрібно щонайменше {min}",
  array_long: "{n} записів, максимум {max}",
  value: "{got} — допустимо: {options}",
  day_key: "{got} — лише малі латинські літери, цифри й дефіс (до 32 символів)",
  group: "{got} — одна велика латинська літера (A–Z)",
  reps_or_duration: "потрібне або reps, або durationSec",
  reps_and_duration: "і reps, і durationSec — залиш одне",
  rir_and_rpe: "і rir, і rpe — залиш одне (RIR = 10 − RPE)",
  weeks_count: "{n} записів, а lengthWeeks = {len}",
  week_order: "номер тижня {got}, а за порядком має бути {want}",
  min_gt_max: "min {min} більший за max {max}",
  not_integer: "{got} — потрібне ціле число",
  duplicate_key: "ключ «{key}» уже є в days[{other}]",
  duplicate_weekday: "день тижня {weekday} уже зайнятий days[{other}]",
  group_not_adjacent: "літера суперсету «{group}» стоїть не в сусідніх вправах",
  invalid: "невірне значення",
  // Попередження
  days_count: "daysPerWeek = {n}, а днів у плані {m}",
  no_rest: "немає restSec — візьму відпочинок із налаштувань",
  weekday_partial: "weekday є не в усіх днів — дні підуть по черзі, без днів тижня",
  group_single: "суперсет «{group}» з однієї вправи",
};

const EN: Record<keyof typeof UK, string> = {
  no_json: "no JSON found in the reply — return the plan as one ```json block",
  unexpected_end: "the JSON is cut off (line {line}) — the reply is incomplete",
  trailing_comma: "extra comma before the end of a list or object (line {line}, column {col})",
  unexpected_token: "unexpected character “{found}” (line {line}, column {col})",
  bad_string: "broken string: line break or unknown escape (line {line}, column {col})",
  bad_number: "broken number (line {line}, column {col})",
  comment: "comments are not allowed in JSON (line {line}, column {col})",
  missing: "required field is missing",
  type: "{got}; expected {expected}",
  range: '{got}; expected a number or { "min": {min}, "max": {max} }',
  unknown_key: "unknown field — remove it",
  too_small: "{got} is below the minimum {min}",
  too_small_exclusive: "{got} — must be greater than {min}",
  too_big: "{got} is above the maximum {max}",
  string_short: "{got} — at least {min} characters",
  string_long: "string is longer than {max} characters",
  array_short: "{n} entries, at least {min} required",
  array_long: "{n} entries, at most {max}",
  value: "{got} — allowed: {options}",
  day_key: "{got} — lower-case Latin letters, digits and hyphens only (up to 32)",
  group: "{got} — one upper-case Latin letter (A–Z)",
  reps_or_duration: "either reps or durationSec is required",
  reps_and_duration: "both reps and durationSec — keep one",
  rir_and_rpe: "both rir and rpe — keep one (RIR = 10 − RPE)",
  weeks_count: "{n} entries, but lengthWeeks = {len}",
  week_order: "week number {got}, but {want} is expected here",
  min_gt_max: "min {min} is greater than max {max}",
  not_integer: "{got} — must be a whole number",
  duplicate_key: "key “{key}” is already used by days[{other}]",
  duplicate_weekday: "weekday {weekday} is already taken by days[{other}]",
  group_not_adjacent: "superset letter “{group}” is used on non-adjacent exercises",
  invalid: "invalid value",
  days_count: "daysPerWeek = {n}, but the plan has {m} days",
  no_rest: "no restSec — the default rest from settings will be used",
  weekday_partial: "not every day has a weekday — days will rotate in order",
  group_single: "superset “{group}” has a single exercise",
};

const TYPE_NAMES: Record<PlanLang, Record<string, string>> = {
  uk: {
    number: "число",
    int: "ціле число",
    string: "рядок",
    object: "обʼєкт",
    array: "масив",
    boolean: "true або false",
  },
  en: {
    number: "a number",
    int: "a whole number",
    string: "a string",
    object: "an object",
    array: "an array",
    boolean: "true or false",
  },
};

export function planMessage(lang: PlanLang, code: string, params: Params = {}): string {
  const dict = lang === "en" ? EN : UK;
  const text = dict[code] ?? dict.invalid ?? code;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}

/** Як показати значення в повідомленні: `рядок "6-8"`, `число 12`, `обʼєкт`. */
export function describeValue(v: unknown, lang: PlanLang): string {
  const uk = lang === "uk";
  if (v === undefined) return uk ? "нічого" : "nothing";
  if (v === null) return "null";
  if (typeof v === "string") {
    const s = v.length > 40 ? `${v.slice(0, 40)}…` : v;
    return uk ? `рядок "${s}"` : `string "${s}"`;
  }
  if (typeof v === "number") return uk ? `число ${v}` : `number ${v}`;
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return uk ? "масив" : "an array";
  return uk ? "обʼєкт" : "an object";
}

function valueAt(root: unknown, path: readonly PathPart[]): unknown {
  let cur = root;
  for (const p of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[p];
  }
  return cur;
}

/** Приклад діапазону для повідомлення: з рядка "6-8" — 6 і 8, інакше 6 і 8. */
function rangeExample(v: unknown): { min: number; max: number } {
  if (typeof v === "string") {
    const m = /(\d+)\D+(\d+)/.exec(v);
    if (m?.[1] && m[2]) return { min: Number(m[1]), max: Number(m[2]) };
  }
  return { min: 6, max: 8 };
}

const RANGE_KEYS = new Set(["reps", "durationSec", "rir", "rpe"]);

function issueToPlan(issue: z.core.$ZodIssue, root: unknown, lang: PlanLang): PlanIssue[] {
  const path = issue.path as PathPart[];
  const v = valueAt(root, path);
  const got = describeValue(v, lang);
  const at = formatPath(path);
  const msg = (code: string, params: Params = {}, p = at): PlanIssue => ({
    path: p,
    code,
    message: planMessage(lang, code, { got, ...params }),
  });
  const last = path[path.length - 1];
  switch (issue.code) {
    case "invalid_type": {
      if (v === undefined) return [msg("missing")];
      const expected = TYPE_NAMES[lang][issue.expected] ?? issue.expected;
      return [msg("type", { expected })];
    }
    case "unrecognized_keys":
      return issue.keys.map((k) => msg("unknown_key", {}, formatPath([...path, k])));
    case "too_small": {
      const min = Number(issue.minimum);
      if (issue.origin === "array")
        return [msg("array_short", { n: Array.isArray(v) ? v.length : 0, min })];
      if (issue.origin === "string") return [msg("string_short", { min })];
      return [msg(issue.inclusive === false ? "too_small_exclusive" : "too_small", { min })];
    }
    case "too_big": {
      const max = Number(issue.maximum);
      if (issue.origin === "array")
        return [msg("array_long", { n: Array.isArray(v) ? v.length : 0, max })];
      if (issue.origin === "string") return [msg("string_long", { max })];
      return [msg("too_big", { max })];
    }
    case "invalid_value":
      return [msg("value", { options: issue.values.map((x) => String(x)).join(", ") })];
    case "invalid_format":
      if (last === "key") return [msg("day_key")];
      if (last === "group") return [msg("group")];
      return [msg("invalid")];
    case "invalid_union": {
      const union = issue as { note?: string; options?: unknown[] };
      if (union.note === "No matching discriminator") {
        const options = union.options ?? [];
        if (v === undefined) return [msg("missing")];
        return [msg("value", { options: options.map(String).join(", ") })];
      }
      // Діапазон { min, max } з помилкою всередині — показати внутрішню.
      if (
        typeof last === "string" &&
        RANGE_KEYS.has(last) &&
        v &&
        typeof v === "object" &&
        !Array.isArray(v)
      ) {
        const inner = (issue.errors ?? []).find((branch) =>
          branch.some((e) => e.path.length > 0 || e.code === "unrecognized_keys"),
        );
        if (inner) {
          return inner.flatMap((e) =>
            issueToPlan({ ...e, path: [...path, ...e.path] } as z.core.$ZodIssue, root, lang),
          );
        }
      }
      if (typeof last === "string" && RANGE_KEYS.has(last)) return [msg("range", rangeExample(v))];
      return [msg("invalid")];
    }
    case "custom": {
      const code = issue.message;
      if (code === "reps_or_duration" || code === "reps_and_duration" || code === "rir_and_rpe") {
        return [msg(code)];
      }
      return [msg("invalid")];
    }
    default:
      return [msg("invalid")];
  }
}

type Range = number | { min: number; max: number };
const lo = (r: Range) => (typeof r === "number" ? r : r.min);
const hi = (r: Range) => (typeof r === "number" ? r : r.max);

/** Перевірки понад схему: тижні, ключі, дні тижня, діапазони, суперсети. */
export function checkPlanSemantics(
  plan: SportPlan,
  lang: PlanLang,
): { errors: PlanIssue[]; warnings: PlanIssue[] } {
  const errors: PlanIssue[] = [];
  const warnings: PlanIssue[] = [];
  const err = (path: PathPart[], code: string, params: Params = {}) =>
    errors.push({ path: formatPath(path), code, message: planMessage(lang, code, params) });
  const warn = (path: PathPart[], code: string, params: Params = {}) =>
    warnings.push({ path: formatPath(path), code, message: planMessage(lang, code, params) });

  if (plan.weeks.length !== plan.lengthWeeks) {
    err(["weeks"], "weeks_count", { n: plan.weeks.length, len: plan.lengthWeeks });
  }
  plan.weeks.forEach((w, i) => {
    if (w.week !== i + 1) err(["weeks", i, "week"], "week_order", { got: w.week, want: i + 1 });
  });
  if (plan.days.length !== plan.daysPerWeek) {
    warn(["days"], "days_count", { n: plan.daysPerWeek, m: plan.days.length });
  }
  const keys = new Map<string, number>();
  const weekdays = new Map<number, number>();
  const withWeekday = plan.days.filter((d) => d.weekday !== undefined).length;
  if (withWeekday > 0 && withWeekday < plan.days.length) warn(["days"], "weekday_partial");

  plan.days.forEach((day, di) => {
    const other = keys.get(day.key);
    if (other !== undefined) err(["days", di, "key"], "duplicate_key", { key: day.key, other });
    else keys.set(day.key, di);
    if (day.weekday !== undefined) {
      const o = weekdays.get(day.weekday);
      if (o !== undefined)
        err(["days", di, "weekday"], "duplicate_weekday", { weekday: day.weekday, other: o });
      else weekdays.set(day.weekday, di);
    }
    const groups = new Map<string, number[]>();
    day.exercises.forEach((it, ii) => {
      const base: PathPart[] = ["days", di, "exercises", ii];
      const ranges: [keyof typeof it, number, boolean][] = [
        ["reps", 100, true],
        ["durationSec", 36_000, true],
        ["rir", 10, true],
        ["rpe", 10, false],
      ];
      for (const [k, max, integer] of ranges) {
        const r = it[k] as Range | undefined;
        if (r === undefined) continue;
        const p = [...base, k as string];
        if (lo(r) > hi(r)) err(p, "min_gt_max", { min: lo(r), max: hi(r) });
        for (const x of new Set([lo(r), hi(r)])) {
          if (integer && !Number.isInteger(x))
            err(p, "not_integer", { got: describeValue(x, lang) });
          else if (x > max) err(p, "too_big", { got: describeValue(x, lang), max });
        }
      }
      if (it.restSec === undefined) warn([...base, "restSec"], "no_rest");
      if (it.group) groups.set(it.group, [...(groups.get(it.group) ?? []), ii]);
    });
    for (const [group, idx] of groups) {
      const first = idx[0] ?? 0;
      if (idx.some((x, n) => x !== first + n)) {
        err(["days", di, "exercises", idx[1] ?? first, "group"], "group_not_adjacent", { group });
      } else if (idx.length === 1) {
        warn(["days", di, "exercises", first, "group"], "group_single", { group });
      }
    }
  });
  return { errors, warnings };
}

const AI_HEAD: Record<PlanLang, string> = {
  uk: "Застосунок не прийняв план. Виправ лише ці місця й поверни повний JSON знову одним блоком ```json:",
  en: "The app did not accept the plan. Fix only these places and return the full JSON again as one ```json block:",
};

/** Текст кнопки «Помилки для ШІ»: шапка + `- шлях — повідомлення.` (не більше 30 рядків). */
export function messageForAi(errors: readonly PlanIssue[], lang: PlanLang): string {
  const lines = errors.slice(0, 30).map((e) => `- ${e.path || "JSON"} — ${e.message}.`);
  if (errors.length > 30)
    lines.push(
      lang === "uk" ? `- …і ще ${errors.length - 30}.` : `- …and ${errors.length - 30} more.`,
    );
  return `${AI_HEAD[lang]}\n\n${lines.join("\n")}\n`;
}

const SMART_QUOTES_RE = /[\u201C\u201D\u201E\u201F\u2033]/;

/** Повна перевірка тексту відповіді ШІ (або вмісту `.json`). Чиста функція. */
export function checkPlanText(text: string, lang: PlanLang = "uk"): PlanCheckResult {
  const fail = (errors: PlanIssue[], extra: Partial<PlanCheckResult> = {}): PlanCheckResult => ({
    ok: false,
    found: true,
    source: null,
    fixes: [],
    errors,
    warnings: [],
    messageForAi: messageForAi(errors, lang),
    plan: null,
    ...extra,
  });
  const block = findJsonBlock(text);
  if (!block) {
    return fail([{ path: "", code: "no_json", message: planMessage(lang, "no_json") }], {
      found: false,
    });
  }
  const fixes: PlanFix[] = [];
  let parsed: unknown;
  try {
    parsed = parseJsonStrict(block.text);
  } catch (e) {
    if (!(e instanceof JsonSyntaxError)) throw e;
    // «Розумні» лапки замість ASCII (копіювання з чату) — безпечне виправлення, якщо після нього JSON читається.
    let recovered = false;
    if (SMART_QUOTES_RE.test(block.text)) {
      try {
        parsed = parseJsonStrict(block.text.replace(/[“”„‟″]/g, '"'));
        fixes.push({ code: "smart_quotes", path: "" });
        recovered = true;
      } catch {
        // Лишаємо першу помилку — вона точніша.
      }
    }
    if (!recovered) {
      const params = { line: e.line, col: e.column, found: e.found.slice(0, 1) };
      return fail([{ path: e.path, code: e.code, message: planMessage(lang, e.code, params) }], {
        source: block.source,
      });
    }
  }
  const fixed = applyPlanFixes(parsed);
  fixes.push(...fixed.fixes);
  const result = sportPlanSchema.safeParse(fixed.value);
  if (!result.success) {
    const errors = result.error.issues.flatMap((i) => issueToPlan(i, fixed.value, lang));
    return fail(errors, { source: block.source, fixes });
  }
  const { errors, warnings } = checkPlanSemantics(result.data, lang);
  return {
    ok: errors.length === 0,
    found: true,
    source: block.source,
    fixes,
    errors,
    warnings,
    messageForAi: errors.length ? messageForAi(errors, lang) : null,
    plan: errors.length ? null : result.data,
  };
}

const FIX_TEXT: Record<PlanLang, Record<PlanFix["code"], string>> = {
  uk: {
    smart_quotes: "«розумні» лапки замінено на звичайні",
    number_string: "число в рядку → число",
    range_string: "рядок діапазону → { min, max }",
    rpe_to_rir: "RPE → RIR (RIR = 10 − RPE)",
    rir_round: "RIR округлено до цілого",
    week_number: "додано номер тижня за порядком",
    weeks_generated: "тижні 1…lengthWeeks створено автоматично",
    order_field: "поле порядку прибрано (порядок — за списком)",
    day_key: "ключ дня створено з назви",
    group_case: "літера суперсету — велика",
  },
  en: {
    smart_quotes: "smart quotes replaced with plain ones",
    number_string: "number in a string → number",
    range_string: "range string → { min, max }",
    rpe_to_rir: "RPE → RIR (RIR = 10 − RPE)",
    rir_round: "RIR rounded to a whole number",
    week_number: "week number added from the order",
    weeks_generated: "weeks 1…lengthWeeks generated",
    order_field: "order field removed (the list order is used)",
    day_key: "day key made from the name",
    group_case: "superset letter upper-cased",
  },
};

/** Людський опис автовиправлення для UI. */
export function fixText(fix: PlanFix, lang: PlanLang = "uk"): string {
  return FIX_TEXT[lang][fix.code];
}
