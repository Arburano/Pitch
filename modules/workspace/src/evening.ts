import { defineCommand } from "@study/commands";
import { z } from "zod";
import { repos, type Task, type TaskView, timeZoneOf, toView, type WorkspaceCtx } from "./context";
import { addDays, DATE_RE, isValidDate, localDateOf } from "./dates";
import { computeDay, parseSkip } from "./day";

/** Вечір дня `date`: з чого складати план на наступний день. */
export interface EveningGroups<T> {
  /** Уже на завтра: план або термін на цей день. */
  tomorrow: T[];
  /** Не зроблено: план або термін на `date` чи раніше; спершу сьогоднішні. */
  left: T[];
  /** «Вхідні»: без проєкту й без дати. */
  inbox: T[];
}

type EveningTask = Pick<
  Task,
  | "id"
  | "parentId"
  | "projectId"
  | "status"
  | "priority"
  | "planDate"
  | "planTime"
  | "dueLocalDate"
  | "dueLocalTime"
  | "createdAt"
>;

/** Задача саме на цей день, а не лишилась від попередніх. */
export const isOfDay = (t: Pick<EveningTask, "planDate" | "dueLocalDate">, date: string) =>
  t.planDate === date || t.dueLocalDate === date;

/** Година задачі в дні `date`: план або термін з часом. */
export const timeOn = (
  t: Pick<EveningTask, "planDate" | "planTime" | "dueLocalDate" | "dueLocalTime">,
  date: string,
): string | null =>
  (t.planDate === date ? t.planTime : null) ?? (t.dueLocalDate === date ? t.dueLocalTime : null);

export function eveningGroups<T extends EveningTask>(
  tasks: readonly T[],
  date: string,
): EveningGroups<T> {
  const target = addDays(date, 1);
  const out: EveningGroups<T> = { tomorrow: [], left: [], inbox: [] };
  for (const t of tasks) {
    if (t.status !== "todo" && t.status !== "doing") continue;
    // Уже перенесено далі — ні сьогодні не зроблено, ні на завтра.
    if (t.planDate !== null && t.planDate > target) continue;
    if (isOfDay(t, target)) out.tomorrow.push(t);
    else if (t.planDate !== null || (t.dueLocalDate !== null && t.dueLocalDate <= date)) {
      out.left.push(t);
    } else if (t.dueLocalDate === null && t.projectId === null && t.parentId === null) {
      out.inbox.push(t);
    }
  }
  const byPriority = (a: T, b: T) =>
    a.priority - b.priority || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  out.tomorrow.sort((a, b) => {
    const [x, y] = [timeOn(a, target) ?? "~", timeOn(b, target) ?? "~"];
    return x === y ? byPriority(a, b) : x < y ? -1 : 1;
  });
  out.left.sort((a, b) => Number(isOfDay(b, date)) - Number(isOfDay(a, date)) || byPriority(a, b));
  out.inbox.sort(byPriority);
  // Підзадача йде разом із батьківською.
  const dedupe = (xs: T[]) => {
    const ids = new Set(xs.map((t) => t.id));
    return xs.filter((t) => t.parentId === null || !ids.has(t.parentId));
  };
  return { tomorrow: dedupe(out.tomorrow), left: dedupe(out.left), inbox: out.inbox };
}

export interface EveningReview extends EveningGroups<TaskView> {
  date: string;
  /** День, на який складається план (`date` + 1). */
  target: string;
  /** Прибрані з плану цього дня («не завтра»); у групах вони лишаються. */
  skipped: string[];
  /** Тренування того дня (блок плану). */
  workout: { label: string | null; start: string; end: string } | null;
  /** Скільки хвилин того дня відведено під задачі. */
  capacityMin: number;
}

const dateInput = z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date");

export const dayEvening = defineCommand({
  id: "ws.day.evening",
  summary:
    "Evening review for planning the next day: what is already on it, what was not done by the end of the date, inbox tasks",
  input: z.object({ date: dateInput.optional().describe("the ending day, default today") }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<EveningReview> => {
    const date = input.date ?? localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const target = addDays(date, 1);
    const groups = eveningGroups(await repos(ctx).tasks.list(), date);
    const { plan, row } = await computeDay(ctx, target);
    const skipped = parseSkip(row?.skipJson);
    const gym = plan.blocks.find((b) => b.kind === "gym" && b.sport !== "done");
    return {
      date,
      target,
      tomorrow: groups.tomorrow.map(toView),
      left: groups.left.map(toView),
      inbox: groups.inbox.map(toView),
      skipped,
      workout: gym ? { label: gym.label, start: gym.start, end: gym.end } : null,
      capacityMin: plan.capacityMin,
    };
  },
});
