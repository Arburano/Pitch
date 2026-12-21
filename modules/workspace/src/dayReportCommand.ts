import { defineCommand } from "@study/commands";
import { z } from "zod";
import { repos, timeZoneOf, type WorkspaceCtx } from "./context";
import { addDays, DATE_RE, isValidDate, localDateOf } from "./dates";
import { computeDay, parseSkip } from "./day";
import { buildDayReport, type DayReport, type PlanStatus } from "./dayReport";
import type { DayPlan, PlanBlock, PlanItem } from "./planner";
import { appTotals } from "./usage";
import { isAgent, readDayUsage, readUsageSettings } from "./usageCommands";

/**
 * Звіт для агента: окрема коротка форма лише із задачами. `appUsage` є тільки тоді, коли
 * власник увімкнув «Показувати агенту використання застосунків», і містить лише назви й хвилини
 * за день — без годин, назв пакетів, категорій і похідних чисел.
 */
export interface AgentDayReport {
  date: string;
  timeZone: string;
  totals: { focusMinutes: number; planned: number; plannedDone: number; done: number };
  /** Лише години, у яких щось було. */
  hours: {
    hour: string;
    focus: { title: string | null; minutes: number }[];
    done: string[];
    planned: { title: string; status: PlanStatus }[];
  }[];
  appUsage?: { name: string; minutes: number }[];
}

const AGENT_MAX_APPS = 20;

type Snapshot = { items: PlanItem[]; blocks: PlanBlock[] };

const isTimed = (x: unknown): boolean => {
  const o = x as { startAt?: unknown; endAt?: unknown } | null;
  return (
    typeof o?.startAt === "string" &&
    typeof o.endAt === "string" &&
    !Number.isNaN(Date.parse(o.startAt)) &&
    !Number.isNaN(Date.parse(o.endAt))
  );
};

/** Знімок `items_json`; битий або з іншої версії — порожній. */
function parseSnapshot(json: string | null | undefined): Snapshot | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<DayPlan> | null;
    const list = <T>(x: T[] | undefined) => (Array.isArray(x) ? x.filter(isTimed) : []);
    return { items: list(v?.items), blocks: list(v?.blocks) };
  } catch {
    return null;
  }
}

async function loadReport(ctx: WorkspaceCtx, date: string, withUsage: boolean): Promise<DayReport> {
  const timeZone = timeZoneOf(ctx);
  const nowMs = ctx.now().getTime();
  // Звіт нічого не пише: як `agent`, розрахунок дня не створює типових шаблонів.
  const readOnly: WorkspaceCtx = { ...ctx, caller: "agent" };
  const { plan, row } = await computeDay(readOnly, date);
  const snapshot = parseSnapshot(row?.itemsJson);
  // Минулий день — блоки, якими вони були тоді; шаблон відтоді могли змінити.
  const past = date < localDateOf(nowMs, timeZone);
  const blocks = past && snapshot?.blocks.length ? snapshot.blocks : plan.blocks;
  const lastNight = (await computeDay(readOnly, addDays(date, -1))).plan.blocks.filter(
    (b) => b.kind === "sleep",
  );
  const r = repos(ctx);
  return buildDayReport({
    date,
    timeZone,
    nowMs,
    entries: await r.timeEntries.list(),
    tasks: await r.tasks.list(),
    projects: await r.projects.list(),
    planItems: snapshot?.items ?? [],
    skip: parseSkip(row?.skipJson),
    blocks: [...lastNight, ...blocks],
    usage: withUsage ? await readDayUsage(ctx, date) : { state: "none", sessions: [] },
  });
}

async function agentReport(ctx: WorkspaceCtx, date: string): Promise<AgentDayReport> {
  // Сеанси сюди не потрапляють взагалі, тож і похідні від них числа — теж.
  const report = await loadReport(ctx, date, false);
  const { focusMinutes, planned, plannedDone, done } = report.totals;
  const out: AgentDayReport = {
    date,
    timeZone: report.timeZone,
    totals: { focusMinutes, planned, plannedDone, done },
    hours: report.hours
      .filter((h) => h.focus.length || h.done.length || h.planned.length)
      .map((h) => ({
        hour: h.hour,
        focus: h.focus.map(({ title, minutes }) => ({ title, minutes })),
        done: h.done.map((d) => d.title),
        planned: h.planned.map(({ title, status }) => ({ title, status })),
      })),
  };
  if (!(await readUsageSettings(ctx.store)).showToAgent) return out;
  const { state, sessions } = await readDayUsage(ctx, date);
  // Не збиралось — не «нуль хвилин».
  if (state === "none") return out;
  out.appUsage = appTotals(sessions)
    .filter((a) => a.minutes > 0)
    .slice(0, AGENT_MAX_APPS)
    .map((a) => ({ name: a.label, minutes: a.minutes }));
  return out;
}

/** Користувачу — `DayReport`, агенту — `AgentDayReport`. */
export const dayReport = defineCommand({
  id: "ws.day.report",
  summary:
    "What was done on a day (default today), hour by hour: tracked time, completed tasks, planned vs done. App usage only if the owner allowed it",
  input: z.object({
    date: z
      .string()
      .regex(DATE_RE, "YYYY-MM-DD")
      .refine(isValidDate, "no such date")
      .optional()
      .describe("local date, default today"),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<DayReport | AgentDayReport> => {
    const date = input.date ?? localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    return isAgent(ctx, meta) ? agentReport(ctx, date) : loadReport(ctx, date, true);
  },
});
