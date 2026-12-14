import { defineCommand } from "@study/commands";
import { z } from "zod";
import { repos, type Task, timeZoneOf, type WorkspaceCtx } from "./context";
import { addDays, DATE_RE, datesIn, isValidDate, localDateOf, periodOf, zonedToUtc } from "./dates";
import { clippedMs } from "./timer";

export const REVIEW_PERIODS = ["day", "week", "month"] as const;
export type ReviewPeriod = (typeof REVIEW_PERIODS)[number];

export interface ReviewDay {
  date: string;
  /** Задачі з терміном цього дня (крім скасованих). */
  planned: number;
  /** Із запланованих на цей день — виконані (коли завгодно). */
  plannedDone: number;
  /** Виконані цього дня (за `completed_at`), незалежно від терміну. */
  done: number;
}

export interface ReviewTotals {
  from: string;
  to: string;
  planned: number;
  plannedDone: number;
  done: number;
  /** plannedDone / planned у відсотках (ціле) або null, якщо нічого не заплановано. */
  rate: number | null;
}

export interface Change {
  delta: number;
  /** Зміна у відсотках з одним знаком або null, якщо попереднє значення 0. */
  pct: number | null;
}

export interface ProjectFocus {
  /** null — «Вхідні». */
  projectId: string | null;
  name: string | null;
  /** Виконані за період задачі проєкту. */
  done: number;
  /** Відстежений час за період, хвилини (записи тайм-трекера, обрізані межами періоду). */
  minutes: number;
}

export interface ReviewSummary extends ReviewTotals {
  period: ReviewPeriod;
  timeZone: string;
  days: ReviewDay[];
  /** Фокус по проєктах: від більшого відстеженого часу, далі за виконаними задачами. */
  focus: ProjectFocus[];
  /** Усього відстежено за період, хвилини. */
  focusMinutes: number;
  /** Днів поспіль із ≥1 виконаною задачею, що закінчуються кінцем періоду (або сьогодні). */
  streak: number;
  previous: ReviewTotals;
  change: { done: Change; planned: Change };
}

function totalsOf(tasks: Task[], from: string, to: string, tz: string): ReviewDay[] {
  return datesIn(from, to).map((date) => {
    const due = tasks.filter((t) => t.dueLocalDate === date && t.status !== "cancelled");
    return {
      date,
      planned: due.length,
      plannedDone: due.filter((t) => t.status === "done").length,
      done: tasks.filter(
        (t) =>
          t.status === "done" && t.completedAt !== null && localDateOf(t.completedAt, tz) === date,
      ).length,
    };
  });
}

function sum(days: ReviewDay[], from: string, to: string): ReviewTotals {
  const planned = days.reduce((a, d) => a + d.planned, 0);
  const plannedDone = days.reduce((a, d) => a + d.plannedDone, 0);
  const done = days.reduce((a, d) => a + d.done, 0);
  return {
    from,
    to,
    planned,
    plannedDone,
    done,
    rate: planned ? Math.round((plannedDone / planned) * 100) : null,
  };
}

const change = (cur: number, prev: number): Change => ({
  delta: cur - prev,
  pct: prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null,
});

export const reviewSummary = defineCommand({
  id: "ws.review.summary",
  summary:
    "Review a day, week or month: done vs planned, tracked focus minutes per project (and done counts), streak, change",
  input: z.object({
    period: z.enum(REVIEW_PERIODS).default("week"),
    date: z
      .string()
      .regex(DATE_RE, "YYYY-MM-DD")
      .refine(isValidDate, "no such date")
      .optional()
      .describe("any day inside the period, default today"),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<ReviewSummary> => {
    const tz = timeZoneOf(ctx);
    const todayLocal = localDateOf(ctx.now().getTime(), tz);
    const anchor = input.date ?? todayLocal;
    const { from, to } = periodOf(input.period, anchor);
    const prev = periodOf(input.period, addDays(from, -1));
    const { tasks: taskRepo, projects: projectRepo, timeEntries: timeRepo } = repos(ctx);
    const tasks = await taskRepo.list();

    const days = totalsOf(tasks, from, to, tz);
    const cur = sum(days, from, to);
    const previous = sum(totalsOf(tasks, prev.from, prev.to, tz), prev.from, prev.to);

    const doneIn = tasks.filter((t) => {
      if (t.status !== "done" || t.completedAt === null) return false;
      const d = localDateOf(t.completedAt, tz);
      return d >= from && d <= to;
    });
    const names = new Map((await projectRepo.list()).map((p) => [p.id, p.name]));
    const byProject = new Map<string | null, { done: number; ms: number }>();
    const slot = (id: string | null) => {
      const v = byProject.get(id) ?? { done: 0, ms: 0 };
      byProject.set(id, v);
      return v;
    };
    for (const t of doneIn) slot(t.projectId).done++;
    // Межі періоду — місцева північ: коректно для днів зі зсувом літнього часу.
    const fromMs = zonedToUtc(from, null, tz);
    const toMs = zonedToUtc(addDays(to, 1), null, tz);
    const nowMs = ctx.now().getTime();
    let totalMs = 0;
    for (const e of await timeRepo.list()) {
      const clipped = clippedMs(e, fromMs, toMs, nowMs);
      if (clipped <= 0) continue;
      slot(e.projectId).ms += clipped;
      totalMs += clipped;
    }
    const focus = [...byProject].map(([projectId, v]) => ({
      projectId,
      name: projectId === null ? null : (names.get(projectId) ?? null),
      done: v.done,
      minutes: Math.round(v.ms / 60_000),
    }));
    focus.sort(
      (a, b) =>
        b.minutes - a.minutes ||
        b.done - a.done ||
        (a.name ?? "").localeCompare(b.name ?? "", "uk"),
    );

    const doneDays = new Set(
      tasks
        .filter((t) => t.status === "done" && t.completedAt !== null)
        .map((t) => localDateOf(t.completedAt as number, tz)),
    );
    // Рядкові дати YYYY-MM-DD порівнюються лексикографічно.
    let day = to.localeCompare(todayLocal) < 0 ? to : todayLocal;
    // Сьогодні ще не скінчилось: без виконаних сьогодні серія рахується від учора.
    if (day === todayLocal && !doneDays.has(day)) day = addDays(day, -1);
    let streak = 0;
    while (doneDays.has(day)) {
      streak++;
      day = addDays(day, -1);
    }

    return {
      period: input.period,
      timeZone: tz,
      ...cur,
      days,
      focus,
      focusMinutes: Math.round(totalMs / 60_000),
      streak,
      previous,
      change: {
        done: change(cur.done, previous.done),
        planned: change(cur.planned, previous.planned),
      },
    };
  },
});
