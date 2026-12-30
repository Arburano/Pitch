import { defineCommand } from "@study/commands";
import { createRepository, type Row, schema } from "@study/db";
import { z } from "zod";
import { proposalRowId, type WorkspaceCtx } from "./context";
import { deviceTimeZone, isValidDate, localDateOf } from "./dates";
import { WorkspaceError } from "./errors";

/** Цілі на рік, квартал і тиждень (`ws_goal`). Період — ключ `2026`, `2026-Q4`, `2026-W53`. */
export const GOAL_PERIODS = ["year", "quarter", "week"] as const;
export type GoalPeriod = (typeof GOAL_PERIODS)[number];
export type Goal = Row<typeof schema.wsGoal>;

const KEY_RE: Record<GoalPeriod, RegExp> = {
  year: /^\d{4}$/,
  quarter: /^\d{4}-Q[1-4]$/,
  week: /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/,
};

const DAY = 86_400_000;
const two = (n: number) => String(n).padStart(2, "0");

const utcOf = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};

/** ISO-тиждень: рік і номер визначає четвер тижня. */
function isoWeek(date: string): { year: number; week: number } {
  const t = utcOf(date);
  const monday0 = (new Date(t).getUTCDay() + 6) % 7;
  const thursday = t + (3 - monday0) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  return { year, week: 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY)) };
}

export function periodKey(period: GoalPeriod, date: string): string {
  if (period === "week") {
    const w = isoWeek(date);
    return `${w.year}-W${two(w.week)}`;
  }
  const year = date.slice(0, 4);
  if (period === "year") return year;
  return `${year}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
}

/** Перший і останній день періоду (YYYY-MM-DD). */
export function periodRange(period: GoalPeriod, key: string): { from: string; to: string } {
  const year = Number(key.slice(0, 4));
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  if (period === "year") return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (period === "quarter") {
    const q = Number(key.slice(-1));
    return {
      from: iso(Date.UTC(year, (q - 1) * 3, 1)),
      to: iso(Date.UTC(year, q * 3, 0)),
    };
  }
  const jan4 = Date.UTC(year, 0, 4);
  const firstMonday = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  const from = firstMonday + (Number(key.slice(-2)) - 1) * 7 * DAY;
  return { from: iso(from), to: iso(from + 6 * DAY) };
}

/** Сусідній період: `step` = −1 попередній, 1 наступний. */
export function shiftPeriod(period: GoalPeriod, key: string, step: number): string {
  const { from, to } = periodRange(period, key);
  let date = from;
  for (let i = 0; i < Math.abs(step); i++) {
    const { from: f, to: t } = periodRange(period, periodKey(period, date));
    date = new Date(utcOf(step < 0 ? f : t) + (step < 0 ? -DAY : DAY)).toISOString().slice(0, 10);
  }
  return step === 0 ? periodKey(period, to) : periodKey(period, date);
}

const repo = (ctx: WorkspaceCtx) => createRepository(ctx.store, schema.wsGoal);

const byOrder = (a: Goal, b: Goal) =>
  a.sortKey.localeCompare(b.sortKey) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);

async function requireGoal(ctx: WorkspaceCtx, id: string): Promise<Goal> {
  const g = await repo(ctx).get(id);
  if (!g) throw new WorkspaceError("not_found", `Goal ${id} not found`);
  return g;
}

const periodInput = z.enum(GOAL_PERIODS);
const titleInput = z.string().trim().min(1).max(200);

function checkKey(period: GoalPeriod, key: string): string {
  if (!KEY_RE[period].test(key)) {
    throw new WorkspaceError("invalid", `Bad period key "${key}" for ${period}`);
  }
  return key;
}

export interface GoalGroup {
  period: GoalPeriod;
  key: string;
  from: string;
  to: string;
  goals: Goal[];
}

export const goalList = defineCommand({
  id: "ws.goal.list",
  summary: "Goals of the year, quarter and week that contain a date (default today)",
  input: z.object({
    date: z.string().refine(isValidDate, "YYYY-MM-DD").optional(),
    keys: z
      .object({ year: z.string(), quarter: z.string(), week: z.string() })
      .partial()
      .optional()
      .describe("other periods instead of the current ones, e.g. {week: '2027-W01'}"),
  }),
  mutates: false,
  run: async (i, ctx: WorkspaceCtx): Promise<GoalGroup[]> => {
    const date = i.date ?? localDateOf(ctx.now().getTime(), ctx.timeZone ?? deviceTimeZone());
    const rows = await repo(ctx).list();
    return GOAL_PERIODS.map((period) => {
      const key = checkKey(period, i.keys?.[period] ?? periodKey(period, date));
      return {
        period,
        key,
        ...periodRange(period, key),
        goals: rows.filter((g) => g.period === period && g.periodKey === key).sort(byOrder),
      };
    });
  },
});

export const goalAdd = defineCommand({
  id: "ws.goal.add",
  summary: "Add a goal for a year, quarter or week (default: the current one)",
  input: z.object({
    period: periodInput,
    title: titleInput,
    key: z.string().optional().describe("2027, 2027-Q1 or 2027-W01; omitted = current period"),
  }),
  mutates: true,
  run: async (i, ctx: WorkspaceCtx, meta): Promise<Goal> => {
    const today = localDateOf(ctx.now().getTime(), ctx.timeZone ?? deviceTimeZone());
    const key = checkKey(i.period, i.key ?? periodKey(i.period, today));
    const id = await proposalRowId(meta);
    if (id) {
      const existing = await repo(ctx).get(id);
      if (existing) return existing;
    }
    return repo(ctx).insert({
      ...(id ? { id } : {}),
      period: i.period,
      periodKey: key,
      title: i.title,
      sortKey: String(ctx.now().getTime()).padStart(14, "0"),
    });
  },
});

export const goalUpdate = defineCommand({
  id: "ws.goal.update",
  summary: "Rename a goal, mark it done or move it to another period of the same kind",
  input: z.object({
    id: z.string().min(1),
    title: titleInput.optional(),
    done: z.boolean().optional(),
    key: z.string().optional(),
  }),
  mutates: true,
  run: async (i, ctx: WorkspaceCtx): Promise<Goal> => {
    const g = await requireGoal(ctx, i.id);
    const patch = {
      ...(i.title !== undefined ? { title: i.title } : {}),
      ...(i.done !== undefined
        ? { doneAt: i.done ? (g.doneAt ?? ctx.now().toISOString()) : null }
        : {}),
      ...(i.key !== undefined ? { periodKey: checkKey(g.period, i.key) } : {}),
    };
    if (!Object.keys(patch).length) throw new WorkspaceError("invalid", "Nothing to update");
    return (await repo(ctx).update(g.id, patch)) as Goal;
  },
});

export const goalDelete = defineCommand({
  id: "ws.goal.delete",
  summary: "Delete a goal",
  input: z.object({ id: z.string().min(1) }),
  mutates: true,
  run: async (i, ctx: WorkspaceCtx) => {
    const g = await requireGoal(ctx, i.id);
    await repo(ctx).remove(g.id);
    return { deleted: g.id };
  },
});

export const goalCommands = [goalList, goalAdd, goalUpdate, goalDelete];
