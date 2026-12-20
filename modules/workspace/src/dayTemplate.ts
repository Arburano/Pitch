import type { Row, schema } from "@study/db";
import { z } from "zod";
import { TIME_RE, weekdayOf } from "./dates";
import { WorkspaceError } from "./errors";

/**
 * Шаблон дня (W8d, docs/workspace/PROACTIVE.md рішення 1–2 і відповіді власника): формат
 * JSON-колонок `ws_day_template`, перевірка блоків і типові шаблони «Будні» / «Вихідні».
 */

export const BLOCK_KINDS = [
  "sleep",
  "work",
  "focus",
  "gym",
  "meal",
  "commute",
  "free",
  "custom",
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** Блоки, у які планувальник ставить задачі (`commute` — лише короткі, ≤ 15 хв). */
export const PLACEABLE_KINDS: readonly BlockKind[] = ["focus", "work", "free", "commute"];
/** Найдовша задача, що ставиться в блок «в дорозі». */
export const COMMUTE_MAX_MIN = 15;

const timeSchema = z.string().regex(TIME_RE, "HH:MM (24h)");
const weekdaySchema = z.number().int().min(1).max(7).describe("1 = Monday … 7 = Sunday");

export const dayBlockSchema = z.object({
  id: z.string().trim().min(1).max(64),
  kind: z.enum(BLOCK_KINDS),
  start: timeSchema,
  end: timeSchema.describe("may be earlier than start only for sleep (crosses midnight)"),
  label: z.string().trim().max(80).optional(),
  projectIds: z
    .array(z.string().min(1))
    .max(50)
    .optional()
    .describe("only tasks of these projects are placed here; empty/omitted = any"),
  nudge: z.boolean().optional().describe("override: send nudges in this block"),
  days: z
    .array(weekdaySchema)
    .max(7)
    .optional()
    .describe("only on these weekdays of the template (e.g. gym Mon/Wed/Fri); omitted = all"),
});
export type DayBlock = z.output<typeof dayBlockSchema>;

export const quietSchema = z.object({ start: timeSchema, end: timeSchema });
export type QuietHours = z.output<typeof quietSchema>;

/**
 * Правила підказок. Відповідь власника 2: ліміту на день немає (`maxPerDay: null`), пауза —
 * 20 хв, підказки у фокус- і робочих блоках.
 */
export const nudgeSchema = z.object({
  cooldownMin: z.number().int().min(5).max(240).default(20),
  maxPerDay: z.number().int().min(1).max(50).nullable().default(null),
  freeBlocks: z.boolean().default(false),
  workBlocks: z.boolean().default(true),
  checkIns: z.boolean().default(true),
});
export type NudgeRules = z.output<typeof nudgeSchema>;

export const DEFAULT_QUIET: QuietHours = { start: "23:30", end: "08:00" };
export const DEFAULT_NUDGE: NudgeRules = nudgeSchema.parse({});

export interface DayTemplateView {
  id: string;
  name: string;
  weekdays: number[];
  wakeTime: string;
  sleepTime: string;
  morningOffsetMin: number;
  blocks: DayBlock[];
  quiet: QuietHours;
  nudge: NudgeRules;
  sortKey: string;
  updatedAt: number;
}

export type DayTemplateRow = Row<typeof schema.wsDayTemplate>;

/** ISO-день тижня дати: 1 = пн … 7 = нд. */
export const isoWeekday = (date: string) => weekdayOf(date) + 1;

export const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

export const hhmm = (minutes: number) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function parseJson(json: string | null): unknown {
  if (json === null) return null;
  try {
    return JSON.parse(json);
  } catch {
    // Битий JSON з іншого пристрою — читаємо як порожнє, рядок не губимо.
    return null;
  }
}

/** Блоки з JSON: невалідні елементи відкидаються (дані могли прийти з новішої версії). */
export function parseBlocks(json: string | null): DayBlock[] {
  const raw = parseJson(json);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const p = dayBlockSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
}

export function parseWeekdays(json: string): number[] {
  const raw = parseJson(json);
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))].sort(
    (a, b) => a - b,
  );
}

export function toTemplateView(row: DayTemplateRow): DayTemplateView {
  const quiet = quietSchema.safeParse(parseJson(row.quietJson));
  const nudge = nudgeSchema.safeParse(parseJson(row.nudgeJson) ?? {});
  return {
    id: row.id,
    name: row.name,
    weekdays: parseWeekdays(row.weekdaysJson),
    wakeTime: TIME_RE.test(row.wakeTime) ? row.wakeTime : "08:00",
    sleepTime: TIME_RE.test(row.sleepTime) ? row.sleepTime : "23:30",
    morningOffsetMin: row.morningOffsetMin,
    blocks: parseBlocks(row.blocksJson),
    quiet: quiet.success ? quiet.data : { start: row.sleepTime, end: row.wakeTime },
    nudge: nudge.success ? nudge.data : DEFAULT_NUDGE,
    sortKey: row.sortKey,
    updatedAt: row.updatedAt,
  };
}

/** Інтервали блоку у хвилинах від початку дня; сон через північ — два шматки. */
function blockRanges(b: DayBlock): [number, number][] {
  const s = minutesOf(b.start);
  const e = minutesOf(b.end);
  if (e > s) return [[s, e]];
  return [
    [s, 1440],
    [0, e],
  ];
}

/**
 * Перевірка блоків: унікальні id, `start < end` (крім сну через північ), без перетинів у
 * межах кожного дня тижня (блоки з різними `days` можуть займати той самий час).
 * Кидає `WorkspaceError("invalid")`.
 */
export function validateBlocks(blocks: readonly DayBlock[], weekdays: readonly number[]): void {
  const ids = new Set<string>();
  for (const b of blocks) {
    if (ids.has(b.id)) throw new WorkspaceError("invalid", `Duplicate block id ${b.id}`);
    ids.add(b.id);
    if (b.start === b.end) throw new WorkspaceError("invalid", `Block ${b.id} is empty`);
    if (minutesOf(b.end) < minutesOf(b.start) && b.kind !== "sleep") {
      throw new WorkspaceError("invalid", `Only sleep can cross midnight (block ${b.id})`);
    }
  }
  const days = weekdays.length ? weekdays : [1, 2, 3, 4, 5, 6, 7];
  for (const d of days) {
    const active = blocks.filter((b) => !b.days || b.days.includes(d));
    const ranges = active.flatMap((b) => blockRanges(b).map((r) => ({ b, r })));
    ranges.sort((x, y) => x.r[0] - y.r[0]);
    for (let i = 1; i < ranges.length; i++) {
      const prev = ranges[i - 1];
      const cur = ranges[i];
      if (prev && cur && cur.r[0] < prev.r[1]) {
        throw new WorkspaceError(
          "invalid",
          `Blocks ${prev.b.id} and ${cur.b.id} overlap (weekday ${d})`,
        );
      }
    }
  }
}

/** Ключі детермінованих id типових шаблонів: той самий шаблон з двох пристроїв зливається LWW. */
export const DEFAULT_TEMPLATE_KEYS = {
  weekdays: "ws:day-template:weekdays",
  weekend: "ws:day-template:weekend",
} as const;

export interface DefaultTemplate {
  key: keyof typeof DEFAULT_TEMPLATE_KEYS;
  name: string;
  weekdays: number[];
  wakeTime: string;
  sleepTime: string;
  morningOffsetMin: number;
  blocks: DayBlock[];
  quiet: QuietHours;
  nudge: NudgeRules;
  sortKey: string;
}

/**
 * Типові шаблони за відповідями власника (20 груд 2026): підйом 08:00, ранковий план 08:10,
 * спорт пн/ср/пт (поки немає плану Sport), сб–нд вихідні, навчання — у вільних блоках.
 */
export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = [
  {
    key: "weekdays",
    name: "Будні",
    weekdays: [1, 2, 3, 4, 5],
    wakeTime: "08:00",
    sleepTime: "23:30",
    morningOffsetMin: 10,
    blocks: [
      { id: "wd-morning", kind: "custom", start: "08:00", end: "08:45", label: "Ранок" },
      { id: "wd-work-1", kind: "work", start: "09:00", end: "13:00", label: "Робота" },
      { id: "wd-lunch", kind: "meal", start: "13:00", end: "13:45", label: "Обід" },
      { id: "wd-work-2", kind: "work", start: "13:45", end: "17:30", label: "Робота" },
      { id: "wd-focus", kind: "focus", start: "17:30", end: "18:30", label: "Фокус" },
      {
        id: "wd-gym",
        kind: "gym",
        start: "18:45",
        end: "20:00",
        label: "Спортзал",
        days: [1, 3, 5],
      },
      {
        id: "wd-free-nogym",
        kind: "free",
        start: "18:45",
        end: "20:00",
        label: "Навчання",
        days: [2, 4],
      },
      { id: "wd-dinner", kind: "meal", start: "20:00", end: "20:45", label: "Вечеря" },
      { id: "wd-free", kind: "free", start: "20:45", end: "22:45", label: "Навчання" },
      { id: "wd-sleep", kind: "sleep", start: "23:30", end: "08:00", label: "Сон" },
    ],
    quiet: { ...DEFAULT_QUIET },
    nudge: { ...DEFAULT_NUDGE },
    sortKey: "a",
  },
  {
    key: "weekend",
    name: "Вихідні",
    weekdays: [6, 7],
    wakeTime: "08:00",
    sleepTime: "23:30",
    morningOffsetMin: 10,
    blocks: [
      { id: "we-morning", kind: "custom", start: "08:00", end: "09:30", label: "Ранок" },
      { id: "we-free-1", kind: "free", start: "10:00", end: "13:00", label: "Навчання" },
      { id: "we-lunch", kind: "meal", start: "13:00", end: "14:00", label: "Обід" },
      { id: "we-free-2", kind: "free", start: "16:00", end: "18:00", label: "Навчання" },
      { id: "we-dinner", kind: "meal", start: "19:00", end: "20:00", label: "Вечеря" },
      { id: "we-sleep", kind: "sleep", start: "23:30", end: "08:00", label: "Сон" },
    ],
    quiet: { ...DEFAULT_QUIET },
    nudge: { ...DEFAULT_NUDGE },
    sortKey: "b",
  },
];

/** Шаблон, якому належить день тижня дати (перший за `sortKey`, якщо дані з синку перетнулись). */
export function templateForDate(
  templates: readonly DayTemplateView[],
  date: string,
): DayTemplateView | null {
  const d = isoWeekday(date);
  return templates.find((t) => t.weekdays.includes(d)) ?? null;
}

export const compareTemplates = (a: DayTemplateView, b: DayTemplateView) =>
  a.sortKey.localeCompare(b.sortKey) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
