import { defineCommand } from "@study/commands";
import { type NewRow, schema } from "@study/db";
import { and, eq, gte, inArray, isNull, lte, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  anyRow,
  checklistItemSchema,
  checklistJson,
  insertOrExisting,
  linkSchema,
  proposalRowId,
  repos,
  requireProject,
  requireTask,
  resolveDue,
  TASK_STATUSES,
  type Task,
  type TaskView,
  timeZoneOf,
  toView,
  type WorkspaceCtx,
} from "./context";
import { DATE_RE, isValidDate, localDateOf, TIME_RE } from "./dates";
import { WorkspaceError } from "./errors";
import { parseQuick, type QuickResult } from "./quick";
import { normalizeReminders } from "./reminders";
import { anchoredRule, nextOccurrence, normalizeRepeat } from "./repeat";
import { keyBetween, MAX_SORT_KEY, spreadKeys } from "./sortKey";
import { nextOccurrenceKey, uuidv5 } from "./uuid";

const { wsTask } = schema;

export const TASK_SORTS = ["priority", "due", "created"] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

type Sortable = Pick<
  Task,
  "id" | "priority" | "dueLocalDate" | "dueLocalTime" | "createdAt" | "sortKey"
>;

/** Порядок задач у списках. «due»: без дати — в кінці, «весь день» — перед задачами з часом. */
export function compareTasks(a: Sortable, b: Sortable, sort: TaskSort): number {
  const byDue = () => {
    if (a.dueLocalDate !== b.dueLocalDate) {
      if (!a.dueLocalDate) return 1;
      if (!b.dueLocalDate) return -1;
      return a.dueLocalDate < b.dueLocalDate ? -1 : 1;
    }
    return (a.dueLocalTime ?? "").localeCompare(b.dueLocalTime ?? "");
  };
  const byCreated = () => a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  switch (sort) {
    case "priority":
      return a.priority - b.priority || byDue() || byCreated();
    case "due":
      return (
        byDue() || a.priority - b.priority || a.sortKey.localeCompare(b.sortKey) || byCreated()
      );
    case "created":
      return -byCreated();
  }
}

const dateInput = z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date");
const timeInput = z.string().regex(TIME_RE, "HH:MM (24h)");
const remindersInput = z
  .array(z.number().int())
  .max(20)
  .describe("minutes before the due time (all-day tasks: before 09:00 local), e.g. [0, 30]");
const repeatInput = z
  .string()
  .max(200)
  .describe("RRULE subset: FREQ=DAILY|WEEKLY|MONTHLY;INTERVAL=n;BYDAY=MO,TU,… (weekly)");
const checklistInput = z
  .array(z.union([z.string().trim().min(1).max(500), checklistItemSchema]))
  .max(200);
const prioritySchema = z.number().int().min(1).max(4).describe("1 = highest … 4 = normal");
const estimateInput = z
  .number()
  .int()
  .min(5)
  .max(600)
  .describe("estimated minutes, 5–600; omitted = the planner assumes 30");
const planDateInput = dateInput.describe(
  "YYYY-MM-DD: the day the user plans to do it (not the deadline — that is dueDate)",
);
const planTimeInput = timeInput.describe("HH:MM: planned start time, only with planDate");

/** Поля плану задачі (`plan_date` / `plan_time`): час без дати не має сенсу. */
export function resolvePlan(
  date: string | null,
  time: string | null,
): { planDate: string | null; planTime: string | null } {
  if (!date) {
    if (time) throw new WorkspaceError("invalid", "planTime needs planDate");
    return { planDate: null, planTime: null };
  }
  if (!isValidDate(date)) throw new WorkspaceError("invalid", `Bad date "${date}"`);
  if (time !== null && !TIME_RE.test(time))
    throw new WorkspaceError("invalid", `Bad time "${time}"`);
  return { planDate: date, planTime: time };
}

const toItems = (raw: z.output<typeof checklistInput>) =>
  raw.map((x) => (typeof x === "string" ? { text: x, done: false } : x));

export interface TaskDraft {
  title: string;
  projectId?: string | null | undefined;
  parentId?: string | null | undefined;
  note?: string | null | undefined;
  status?: "todo" | "doing" | undefined;
  priority?: number | undefined;
  dueDate?: string | null | undefined;
  dueTime?: string | null | undefined;
  reminders?: number[] | undefined;
  repeat?: string | null | undefined;
  checklist?: { id?: string | undefined; text: string; done: boolean }[] | undefined;
  links?: z.output<typeof linkSchema>[] | undefined;
  source?: "user" | "agent" | "quick" | undefined;
  sortKey?: string | undefined;
  estimateMin?: number | null | undefined;
  planDate?: string | null | undefined;
  planTime?: string | null | undefined;
}

/** Дія агента завжди позначається `agent`, хоч би що було у вводі. */
const sourceOf = (ctx: WorkspaceCtx, s: "user" | "agent" | "quick") =>
  ctx.caller === "agent" ? "agent" : s;

const today = (ctx: WorkspaceCtx, tz = timeZoneOf(ctx)) => localDateOf(ctx.now().getTime(), tz);

/**
 * Створити задачу з перевіркою проєкту, батька, терміну, нагадувань і повтору. З `id`
 * (детермінований, з пропозиції) — повертає вже наявний рядок замість дубля.
 */
export async function createTask(ctx: WorkspaceCtx, d: TaskDraft, id?: string): Promise<TaskView> {
  if (id) {
    const existing = await anyRow(ctx, wsTask, id);
    if (existing) return toView(existing);
  }
  const title = d.title.trim();
  if (!title) throw new WorkspaceError("invalid", "Title is empty");
  let projectId = d.projectId ?? null;
  if (projectId) await requireProject(ctx, projectId);
  if (d.parentId) {
    const parent = await requireTask(ctx, d.parentId);
    if (d.projectId === undefined) projectId = parent.projectId;
    else if (parent.projectId !== projectId) {
      throw new WorkspaceError("invalid", "A subtask must be in its parent's project");
    }
  }
  const tz = timeZoneOf(ctx);
  const repeatRule = normalizeRepeat(d.repeat);
  // Повтору потрібна точка відліку: без дати — сьогодні.
  const dueDate = d.dueDate ?? (repeatRule ? today(ctx, tz) : null);
  const values: NewRow<typeof wsTask> = {
    title,
    projectId,
    parentId: d.parentId ?? null,
    noteMd: d.note ?? null,
    status: d.status ?? "todo",
    priority: d.priority ?? 4,
    ...resolveDue(dueDate, d.dueTime ?? null, tz),
    remindersJson: JSON.stringify(normalizeReminders(d.reminders ?? [])),
    repeatRule,
    checklistJson: checklistJson(d.checklist ?? [], ctx.now().getTime()),
    linksJson: JSON.stringify(d.links ?? []),
    sortKey: d.sortKey ?? "",
    completedAt: null,
    source: sourceOf(ctx, d.source ?? "user"),
    estimateMin: d.estimateMin ?? null,
    ...resolvePlan(d.planDate ?? null, d.planTime ?? null),
  };
  if (!id) return toView(await repos(ctx).tasks.insert(values));
  const { row } = await insertOrExisting(ctx, wsTask, id, () =>
    repos(ctx).tasks.insert({ ...values, id }),
  );
  return toView(row);
}

export const taskAdd = defineCommand({
  id: "ws.task.add",
  summary: "Create a task (in a project or the inbox)",
  input: z.object({
    title: z.string().trim().min(1).max(500),
    projectId: z.string().nullable().optional().describe("null or omitted = inbox"),
    parentId: z.string().optional().describe("parent task for a subtask"),
    note: z.string().max(20000).optional().describe("Markdown"),
    status: z.enum(["todo", "doing"]).default("todo"),
    priority: prioritySchema.default(4),
    dueDate: dateInput.optional().describe("YYYY-MM-DD in the device time zone"),
    dueTime: timeInput.optional().describe("HH:MM; omit for an all-day task"),
    reminders: remindersInput.optional(),
    repeat: repeatInput.optional(),
    checklist: checklistInput.optional(),
    links: z.array(linkSchema).max(50).optional(),
    source: z.enum(["user", "agent", "quick"]).default("user"),
    sortKey: z.string().max(100).optional(),
    estimateMin: estimateInput.optional(),
    planDate: planDateInput.optional(),
    planTime: planTimeInput.optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<TaskView> =>
    createTask(
      ctx,
      { ...input, checklist: input.checklist && toItems(input.checklist) },
      await proposalRowId(meta),
    ),
});

export const taskGet = defineCommand({
  id: "ws.task.get",
  summary: "Show one task with its subtasks",
  input: z.object({ id: z.string() }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<TaskView & { subtasks: TaskView[] }> => {
    const t = await requireTask(ctx, input.id);
    const subs = await repos(ctx).tasks.list(eq(wsTask.parentId, t.id));
    return {
      ...toView(t),
      subtasks: subs.sort((a, b) => compareTasks(a, b, "due")).map(toView),
    };
  },
});

export const taskList = defineCommand({
  id: "ws.task.list",
  summary: "List tasks with filters (project or inbox, status, due range, text) and sorting",
  input: z.object({
    projectId: z.string().optional().describe('project id or "inbox" for tasks without a project'),
    status: z
      .union([z.enum(TASK_STATUSES), z.array(z.enum(TASK_STATUSES))])
      .optional()
      .describe("default: all"),
    open: z.boolean().optional().describe("shortcut for status todo+doing"),
    from: dateInput.optional().describe("due date from, inclusive (excludes undated tasks)"),
    to: dateInput.optional().describe("due date to, inclusive (excludes undated tasks)"),
    q: z.string().optional().describe("text in title or note"),
    parentId: z.string().optional(),
    sort: z.enum(TASK_SORTS).default("due"),
    limit: z.number().int().positive().max(5000).optional(),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<TaskView[]> => {
    const where: SQL[] = [eq(wsTask.isDeleted, false)];
    if (input.projectId === "inbox") where.push(isNull(wsTask.projectId));
    else if (input.projectId) where.push(eq(wsTask.projectId, input.projectId));
    if (input.parentId) where.push(eq(wsTask.parentId, input.parentId));
    const statuses = input.open
      ? ["todo" as const, "doing" as const]
      : input.status === undefined
        ? null
        : [input.status].flat();
    if (statuses) where.push(inArray(wsTask.status, statuses));
    if (input.from) where.push(gte(wsTask.dueLocalDate, input.from));
    if (input.to) where.push(lte(wsTask.dueLocalDate, input.to));
    let rows = (await ctx.store.db
      .select()
      .from(wsTask)
      .where(and(...where))
      .all()) as Task[];
    const q = input.q?.trim().toLocaleLowerCase();
    if (q) {
      rows = rows.filter((r) => `${r.title}\n${r.noteMd ?? ""}`.toLocaleLowerCase().includes(q));
    }
    rows.sort((a, b) => compareTasks(a, b, input.sort));
    if (input.limit) rows = rows.slice(0, input.limit);
    return rows.map(toView);
  },
});

export const taskUpdate = defineCommand({
  id: "ws.task.update",
  summary: "Edit a task; null clears a field (use complete/reopen for done)",
  input: z.object({
    id: z.string(),
    title: z.string().trim().min(1).max(500).optional(),
    note: z.string().max(20000).nullable().optional(),
    status: z.enum(["todo", "doing", "cancelled"]).optional(),
    priority: prioritySchema.optional(),
    dueDate: dateInput.nullable().optional(),
    dueTime: timeInput.nullable().optional(),
    reminders: remindersInput.optional(),
    repeat: repeatInput.nullable().optional(),
    checklist: checklistInput.optional(),
    links: z.array(linkSchema).max(50).optional(),
    sortKey: z.string().max(100).optional(),
    estimateMin: estimateInput.nullable().optional(),
    planDate: planDateInput.nullable().optional().describe("null clears the plan (and planTime)"),
    planTime: planTimeInput.nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<TaskView> => {
    const prev = await requireTask(ctx, input.id);
    const patch: Partial<NewRow<typeof wsTask>> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.note !== undefined) patch.noteMd = input.note;
    if (input.status !== undefined) {
      patch.status = input.status;
      if (prev.status === "done") patch.completedAt = null;
    }
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.reminders !== undefined) {
      patch.remindersJson = JSON.stringify(normalizeReminders(input.reminders));
    }
    const repeat = input.repeat === undefined ? prev.repeatRule : normalizeRepeat(input.repeat);
    if (input.dueDate === null && repeat) {
      throw new WorkspaceError(
        "invalid",
        "A repeating task needs a due date: clear repeat (repeat: null) in the same call",
      );
    }
    if (input.repeat !== undefined) patch.repeatRule = repeat;
    if (input.checklist !== undefined) {
      patch.checklistJson = checklistJson(toItems(input.checklist), ctx.now().getTime());
    }
    if (input.links !== undefined) patch.linksJson = JSON.stringify(input.links);
    if (input.sortKey !== undefined) patch.sortKey = input.sortKey;
    if (input.estimateMin !== undefined) patch.estimateMin = input.estimateMin;
    if (input.planDate !== undefined || input.planTime !== undefined) {
      const date = input.planDate !== undefined ? input.planDate : prev.planDate;
      // Нова дата без часу скидає час (план «на завтра» не тягне старої години).
      const time =
        input.planTime !== undefined
          ? input.planTime
          : input.planDate !== undefined && input.planDate !== prev.planDate
            ? null
            : prev.planTime;
      Object.assign(patch, resolvePlan(date, time));
    }

    const dueTouched = input.dueDate !== undefined || input.dueTime !== undefined;
    let date = input.dueDate !== undefined ? input.dueDate : prev.dueLocalDate;
    if (!date && repeat) date = today(ctx);
    if (dueTouched || date !== prev.dueLocalDate) {
      const time =
        input.dueTime !== undefined
          ? input.dueTime
          : input.dueDate === null
            ? null
            : prev.dueLocalTime;
      // Новий термін — у поясі пристрою; лише зміна часу лишає пояс задачі.
      const tz = input.dueDate === undefined && prev.timeZone ? prev.timeZone : timeZoneOf(ctx);
      Object.assign(patch, resolveDue(date, time, tz));
    }
    if (!Object.keys(patch).length) throw new WorkspaceError("invalid", "Nothing to update");
    return toView((await repos(ctx).tasks.update(prev.id, patch)) as Task);
  },
});

export interface CompleteResult {
  task: TaskView;
  /** Наступний екземпляр повторюваної задачі (новий рядок) або null. */
  next: TaskView | null;
}

/**
 * Вставити рядок із детермінованим id. Якщо паралельний виклик устиг першим (PRIMARY KEY),
 * повертаємо його рядок замість дубля.
 */
async function insertOnce(
  ctx: WorkspaceCtx,
  values: NewRow<typeof wsTask>,
  id: string,
): Promise<Task> {
  try {
    return await repos(ctx).tasks.insert(values);
  } catch (e) {
    const row = await ctx.store.db.select().from(wsTask).where(eq(wsTask.id, id)).get();
    if (row) return row as Task;
    throw e;
  }
}

export const taskComplete = defineCommand({
  id: "ws.task.complete",
  summary: "Mark a task done; a repeating task gets its next occurrence",
  input: z.object({
    id: z.string(),
    withSubtasks: z
      .boolean()
      .default(false)
      .describe("also mark its open subtasks (all levels) done"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<CompleteResult> => {
    const t = await requireTask(ctx, input.id);
    if (input.withSubtasks) {
      const nowMs = ctx.now().getTime();
      for (const s of await descendants(ctx, t.id)) {
        if (s.status === "todo" || s.status === "doing") {
          await repos(ctx).tasks.update(s.id, { status: "done", completedAt: nowMs });
        }
      }
    }
    if (t.status === "done") return { task: toView(t), next: null };
    if (t.status === "cancelled") {
      throw new WorkspaceError("conflict", "Task is cancelled: reopen it first");
    }
    const nowMs = ctx.now().getTime();
    const { tasks } = repos(ctx);
    let next: TaskView | null = null;
    if (t.repeatRule) {
      // Детермінований id: повторне виконання (reopen → complete, подвійний тап, другий
      // пристрій) знаходить уже створений екземпляр і не робить другого.
      const nextId = await uuidv5(nextOccurrenceKey(t.id));
      const existing = await ctx.store.db.select().from(wsTask).where(eq(wsTask.id, nextId)).get();
      if (existing) {
        // М'яко видалений наступний екземпляр не відновлюємо — користувач його прибрав.
        next = existing.isDeleted ? null : toView(existing as Task);
      } else {
        const tz = t.timeZone ?? timeZoneOf(ctx);
        const todayLocal = localDateOf(nowMs, tz);
        const due = t.dueLocalDate ?? todayLocal;
        const nextDate = nextOccurrence(due, t.repeatRule, todayLocal);
        const view = toView(t);
        // Спершу наступний, потім «виконано»: обрив між кроками лишає задачу відкритою,
        // і повторне виконання знайде вже створений екземпляр за id.
        const values: NewRow<typeof wsTask> = {
          id: nextId,
          projectId: t.projectId,
          parentId: t.parentId,
          title: t.title,
          noteMd: t.noteMd,
          status: "todo",
          priority: t.priority,
          ...resolveDue(nextDate, t.dueLocalTime, tz),
          remindersJson: t.remindersJson,
          repeatRule: anchoredRule(t.repeatRule, due),
          checklistJson: JSON.stringify(view.checklist.map((c) => ({ ...c, done: false }))),
          linksJson: t.linksJson,
          sortKey: t.sortKey,
          completedAt: null,
          source: t.source,
          // Оцінка переходить на наступний екземпляр; план (`plan_*`) — ні, він про цей день.
          estimateMin: t.estimateMin,
          planDate: null,
          planTime: null,
        };
        next = toView(await insertOnce(ctx, values, nextId));
      }
    }
    const done = (await tasks.update(t.id, { status: "done", completedAt: nowMs })) as Task;
    return { task: toView(done), next };
  },
});

export const taskReopen = defineCommand({
  id: "ws.task.reopen",
  summary: "Reopen a done or cancelled task",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<TaskView> => {
    const t = await requireTask(ctx, input.id);
    if (t.status === "todo" || t.status === "doing") return toView(t);
    return toView(
      (await repos(ctx).tasks.update(t.id, { status: "todo", completedAt: null })) as Task,
    );
  },
});

async function descendants(ctx: WorkspaceCtx, id: string): Promise<Task[]> {
  const out: Task[] = [];
  let frontier = [id];
  while (frontier.length) {
    const kids = await repos(ctx).tasks.list(inArray(wsTask.parentId, frontier));
    const fresh = kids.filter((k) => !out.some((o) => o.id === k.id) && k.id !== id);
    out.push(...fresh);
    frontier = fresh.map((k) => k.id);
  }
  return out;
}

export const taskDelete = defineCommand({
  id: "ws.task.delete",
  summary: "Delete a task and its subtasks (soft delete, synced to other devices)",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    await requireTask(ctx, input.id);
    const subs = await descendants(ctx, input.id);
    const { tasks } = repos(ctx);
    for (const s of subs) await tasks.remove(s.id);
    await tasks.remove(input.id);
    return { id: input.id, deleted: true, subtasks: subs.length };
  },
});

export const taskMove = defineCommand({
  id: "ws.task.move",
  summary: "Move a task (with its subtasks) to another project or the inbox, or reorder it",
  input: z.object({
    id: z.string(),
    projectId: z.string().nullable().optional().describe("null = inbox"),
    sortKey: z.string().max(100).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<TaskView> => {
    const t = await requireTask(ctx, input.id);
    const patch: Partial<NewRow<typeof wsTask>> = {};
    if (input.sortKey !== undefined) patch.sortKey = input.sortKey;
    const { tasks } = repos(ctx);
    if (input.projectId !== undefined && input.projectId !== t.projectId) {
      if (input.projectId) await requireProject(ctx, input.projectId);
      patch.projectId = input.projectId;
      // Підзадача, що йде в інший проєкт, стає звичайною задачею.
      if (t.parentId) patch.parentId = null;
      for (const s of await descendants(ctx, t.id)) {
        await tasks.update(s.id, { projectId: input.projectId });
      }
    }
    if (!Object.keys(patch).length) return toView(t);
    return toView((await tasks.update(t.id, patch)) as Task);
  },
});

/** Ручний порядок: як «Вручну» в UI — ключ, потім час створення, потім id. */
const byManual = (a: Task, b: Task) =>
  a.sortKey.localeCompare(b.sortKey) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);

export const taskReorder = defineCommand({
  id: "ws.task.reorder",
  summary:
    "Put a task right after `after` or right before `before` (siblings: same project/inbox and parent) in the manual order",
  input: z
    .object({
      id: z.string(),
      after: z.string().optional().describe("sibling that ends up directly above"),
      before: z.string().optional().describe("sibling that ends up directly below"),
    })
    .refine((i) => i.after !== undefined || i.before !== undefined, "after or before is required"),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<{ task: TaskView; rebalanced: number }> => {
    const t = await requireTask(ctx, input.id);
    const where: SQL[] = [
      t.projectId ? eq(wsTask.projectId, t.projectId) : isNull(wsTask.projectId),
      t.parentId ? eq(wsTask.parentId, t.parentId) : isNull(wsTask.parentId),
    ];
    const { tasks } = repos(ctx);
    const siblings = (await tasks.list(and(...where))).filter((x) => x.id !== t.id).sort(byManual);
    const anchor = input.after ?? (input.before as string);
    const at = siblings.findIndex((x) => x.id === anchor);
    if (at < 0 || anchor === t.id) {
      throw new WorkspaceError("invalid", `Task ${anchor} is not a sibling of ${t.id}`);
    }
    const index = input.after !== undefined ? at + 1 : at;
    const lower = siblings[index - 1];
    const upper = siblings[index];
    const key = keyBetween(lower?.sortKey ?? "", upper?.sortKey ?? null);
    if (key !== null && key.length <= MAX_SORT_KEY) {
      return { task: toView((await tasks.update(t.id, { sortKey: key })) as Task), rebalanced: 0 };
    }
    // Немає місця між сусідами (рівні / порожні ключі або задовгий ключ) — нові ключі всім.
    const order = [...siblings.slice(0, index), t, ...siblings.slice(index)];
    const keys = spreadKeys(order.length);
    let rebalanced = 0;
    for (const [i, row] of order.entries()) {
      const k = keys[i] as string;
      if (row.sortKey === k) continue;
      await tasks.update(row.id, { sortKey: k });
      rebalanced++;
    }
    return { task: toView(await requireTask(ctx, t.id)), rebalanced };
  },
});

/** Назва нотатки з шляху: `A/Назва.md` → `Назва`. */
const noteTitle = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

/**
 * Нове значення `ref` після перейменування / переміщення: точний шлях або (з `prefix`) усе
 * всередині теки `from/`. `null` — посилання не стосується.
 */
export function relinkRef(ref: string, from: string, to: string, prefix: boolean): string | null {
  if (ref === from) return to || null;
  if (prefix && ref.startsWith(`${from}/`)) {
    return to === "" ? ref.slice(from.length + 1) : to + ref.slice(from.length);
  }
  return null;
}

export const taskRelink = defineCommand({
  id: "ws.task.relink",
  summary:
    "Rewrite note links of all tasks (done ones too) after a note or folder was renamed or moved",
  input: z.object({
    from: z.string().min(1).describe("old vault-relative path (note .md or folder)"),
    to: z.string().describe("new path; '' (vault root) only with prefix"),
    prefix: z
      .boolean()
      .default(false)
      .describe("also rewrite links inside the folder `from/` (folder rename / move)"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<{ updated: number; ids: string[] }> => {
    if (input.from === input.to) return { updated: 0, ids: [] };
    if (input.to === "" && !input.prefix) {
      throw new WorkspaceError("invalid", "An empty target is only allowed for a folder prefix");
    }
    const { tasks } = repos(ctx);
    const ids: string[] = [];
    for (const t of await tasks.list()) {
      let raw: unknown;
      try {
        raw = JSON.parse(t.linksJson);
      } catch {
        continue; // битий JSON з іншого пристрою не чіпаємо
      }
      if (!Array.isArray(raw)) continue;
      let changed = false;
      const next = raw.map((l: unknown) => {
        if (!l || typeof l !== "object") return l;
        const link = l as { kind?: unknown; ref?: unknown; title?: unknown };
        if (link.kind !== "note" || typeof link.ref !== "string") return l;
        const ref = relinkRef(link.ref, input.from, input.to, input.prefix);
        if (ref === null) return l;
        changed = true;
        // Назва, що збігалася зі старою назвою файлу, іде за файлом.
        const title =
          typeof link.title === "string" && link.title !== noteTitle(link.ref)
            ? link.title
            : noteTitle(ref);
        return { ...link, ref, title };
      });
      if (!changed) continue;
      await tasks.update(t.id, { linksJson: JSON.stringify(next) });
      ids.push(t.id);
    }
    return { updated: ids.length, ids };
  },
});

async function parseWithProjects(ctx: WorkspaceCtx, text: string): Promise<QuickResult> {
  const projects = (await repos(ctx).projects.list()).sort(
    // Активні проєкти мають перевагу над завершеними з тим самим слагом.
    (a, b) => Number(a.status === "done") - Number(b.status === "done"),
  );
  return parseQuick(text, { now: ctx.now(), timeZone: timeZoneOf(ctx), projects });
}

export const taskParse = defineCommand({
  id: "ws.task.parse",
  summary:
    "Parse a quick-add phrase into task fields (date, time, #project, !priority, reminders, repeat) without creating anything",
  input: z.object({ text: z.string().trim().min(1).max(1000) }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<QuickResult> => parseWithProjects(ctx, input.text),
});

export const taskQuick = defineCommand({
  id: "ws.task.quick",
  summary:
    "Quick-add from the UI: create a task from one phrase. Agents: call ws.task.parse, then ws.task.add with the resolved fields",
  input: z.object({
    text: z.string().trim().min(1).max(1000),
    projectId: z.string().optional().describe("project when the phrase has no #tag"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<{ parsed: QuickResult; task: TaskView }> => {
    const parsed = await parseWithProjects(ctx, input.text);
    const d = parsed.draft;
    if (!d.title) throw new WorkspaceError("invalid", "The phrase has no task title");
    const task = await createTask(
      ctx,
      {
        title: d.title,
        projectId: d.projectId ?? input.projectId ?? null,
        priority: d.priority,
        dueDate: d.dueDate,
        dueTime: d.dueTime,
        reminders: d.reminders,
        repeat: d.repeat,
        source: "quick",
      },
      await proposalRowId(meta),
    );
    return { parsed, task };
  },
});
