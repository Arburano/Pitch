import { defineCommand } from "@study/commands";
import { z } from "zod";
import { repos, type Task, type TaskView, timeZoneOf, toView, type WorkspaceCtx } from "./context";
import { addDays, DATE_RE, datesIn, isValidDate, localDateOf, startOfWeek } from "./dates";
import { compareTasks } from "./task";

export interface WeekDay {
  date: string;
  /** Задачі з терміном цього дня, крім скасованих. */
  total: number;
  done: number;
  open: number;
}

export interface TodayResult {
  date: string;
  timeZone: string;
  overdue: TaskView[];
  today: TaskView[];
  noDate: TaskView[];
  /** Виконані цього дня (за `completed_at` у поясі пристрою). */
  done: TaskView[];
  /** Пн–нд тижня, що містить `date`. */
  week: WeekDay[];
}

const isOpen = (t: Task) => t.status === "todo" || t.status === "doing";

export const today = defineCommand({
  id: "ws.today",
  summary: "Tasks for a day: overdue, today, without date, done today, and week strip counts",
  input: z.object({
    date: z
      .string()
      .regex(DATE_RE, "YYYY-MM-DD")
      .refine(isValidDate, "no such date")
      .optional()
      .describe("local date, default today"),
    projectId: z.string().optional().describe('project id or "inbox"'),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<TodayResult> => {
    const tz = timeZoneOf(ctx);
    const date = input.date ?? localDateOf(ctx.now().getTime(), tz);
    let rows = await repos(ctx).tasks.list();
    if (input.projectId === "inbox") rows = rows.filter((t) => t.projectId === null);
    else if (input.projectId) rows = rows.filter((t) => t.projectId === input.projectId);
    const sorted = (xs: Task[]) => xs.sort((a, b) => compareTasks(a, b, "due")).map(toView);
    const open = rows.filter(isOpen);
    const weekStart = startOfWeek(date);
    const week = datesIn(weekStart, addDays(weekStart, 6)).map((d) => {
      const due = rows.filter((t) => t.dueLocalDate === d && t.status !== "cancelled");
      const done = due.filter((t) => t.status === "done").length;
      return { date: d, total: due.length, done, open: due.length - done };
    });
    return {
      date,
      timeZone: tz,
      overdue: sorted(open.filter((t) => t.dueLocalDate !== null && t.dueLocalDate < date)),
      today: sorted(open.filter((t) => t.dueLocalDate === date)),
      noDate: sorted(open.filter((t) => t.dueLocalDate === null)),
      done: rows
        .filter(
          (t) =>
            t.status === "done" &&
            t.completedAt !== null &&
            localDateOf(t.completedAt, tz) === date,
        )
        .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0))
        .map(toView),
      week,
    };
  },
});
