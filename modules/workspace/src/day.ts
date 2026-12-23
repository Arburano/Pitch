import { defineCommand } from "@study/commands";
import { uuidv7 } from "@study/core";
import { type NewRow, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  proposalRowId,
  repos,
  requireTask,
  type Task,
  type TaskView,
  timeZoneOf,
  toView,
  type WorkspaceCtx,
} from "./context";
import { addDays, DATE_RE, isValidDate, localDateOf, TIME_RE, wallOf } from "./dates";
import {
  compareTemplates,
  type DayBlock,
  type DayTemplateView,
  DEFAULT_TEMPLATE_KEYS,
  DEFAULT_TEMPLATES,
  dayBlockSchema,
  minutesOf,
  nudgeSchema,
  parseBlocks,
  quietSchema,
  templateForDate,
  toTemplateView,
  validateBlocks,
} from "./dayTemplate";
import { WorkspaceError } from "./errors";
import { type DayPlan, type PlannerTask, planDay, planSummaryText } from "./planner";
import { readSportDay } from "./sport";
import { uuidv5 } from "./uuid";

const { wsDayTemplate, wsDayPlan } = schema;

const dateInput = z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date");
const timeInput = z.string().regex(TIME_RE, "HH:MM (24h)");
const weekdaysInput = z
  .array(z.number().int().min(1).max(7))
  .max(7)
  .describe("weekdays of the template, 1 = Monday … 7 = Sunday");
const blockInput = dayBlockSchema.extend({
  id: dayBlockSchema.shape.id.optional().describe("omitted = generated"),
});

/** Id знімка плану дня: один рядок на дату на всіх пристроях (LWW). */
export const dayPlanId = (date: string) => uuidv5(`ws:day:${date}`);

type DayPlanRow = Row<typeof wsDayPlan>;

const todayOf = (ctx: WorkspaceCtx) => localDateOf(ctx.now().getTime(), timeZoneOf(ctx));

export async function listTemplates(ctx: WorkspaceCtx): Promise<DayTemplateView[]> {
  return (await repos(ctx).dayTemplates.list()).map(toTemplateView).sort(compareTemplates);
}

async function requireTemplate(ctx: WorkspaceCtx, id: string): Promise<DayTemplateView> {
  const row = await repos(ctx).dayTemplates.get(id);
  if (!row) throw new WorkspaceError("not_found", `Day template ${id} not found`);
  return toTemplateView(row);
}

async function rawTemplate(ctx: WorkspaceCtx, id: string) {
  return ctx.store.db.select().from(wsDayTemplate).where(eq(wsDayTemplate.id, id)).get();
}

/**
 * Створити типові «Будні» / «Вихідні» (ідемпотентно, детерміновані id). Шаблон не створюється,
 * якщо рядок з його id уже був (зокрема видалений користувачем) або його дні вже зайняті.
 */
export async function ensureDefaultTemplates(ctx: WorkspaceCtx): Promise<string[]> {
  const created: string[] = [];
  const existing = await listTemplates(ctx);
  const taken = new Set(existing.flatMap((t) => t.weekdays));
  for (const d of DEFAULT_TEMPLATES) {
    const id = await uuidv5(DEFAULT_TEMPLATE_KEYS[d.key]);
    if (await rawTemplate(ctx, id)) continue;
    if (d.weekdays.some((w) => taken.has(w))) continue;
    try {
      await repos(ctx).dayTemplates.seed({
        id,
        name: d.name,
        weekdaysJson: JSON.stringify(d.weekdays),
        wakeTime: d.wakeTime,
        sleepTime: d.sleepTime,
        morningOffsetMin: d.morningOffsetMin,
        blocksJson: JSON.stringify(d.blocks),
        quietJson: JSON.stringify(d.quiet),
        nudgeJson: JSON.stringify(d.nudge),
        sortKey: d.sortKey,
      });
    } catch (e) {
      // Паралельний виклик устиг першим (PRIMARY KEY) — рядок уже є.
      if (!(await rawTemplate(ctx, id))) throw e;
      continue;
    }
    for (const w of d.weekdays) taken.add(w);
    created.push(id);
  }
  return created;
}

/**
 * Типові шаблони, створені до появи синхронізації й не змінені: найменший `rev`, щоб перший синк
 * цього пристрою не затер налаштований шаблон з іншого.
 */
export async function demoteDefaultTemplates(ctx: WorkspaceCtx): Promise<void> {
  for (const key of Object.values(DEFAULT_TEMPLATE_KEYS)) {
    await repos(ctx).dayTemplates.demoteSeed(await uuidv5(key));
  }
}

function assertNoOverlap(all: readonly DayTemplateView[], id: string | null, weekdays: number[]) {
  for (const t of all) {
    if (t.id === id) continue;
    const clash = weekdays.filter((w) => t.weekdays.includes(w));
    if (clash.length) {
      throw new WorkspaceError(
        "template_overlap",
        `Weekday(s) ${clash.join(", ")} already belong to template "${t.name}"`,
      );
    }
  }
}

async function writeBlocks(ctx: WorkspaceCtx, t: DayTemplateView, blocks: DayBlock[]) {
  validateBlocks(blocks, t.weekdays);
  const row = await repos(ctx).dayTemplates.update(t.id, { blocksJson: JSON.stringify(blocks) });
  return toTemplateView(row as Row<typeof wsDayTemplate>);
}

const newBlockId = async (ctx: WorkspaceCtx, meta: Parameters<typeof proposalRowId>[0]) =>
  `b-${((await proposalRowId(meta)) ?? uuidv7(ctx.now().getTime())).slice(-12)}`;

export const daySetup = defineCommand({
  id: "ws.day.setup",
  summary: "Create the default day templates (weekdays / weekend) if missing (idempotent)",
  input: z.object({}),
  mutates: true,
  run: async (_input, ctx: WorkspaceCtx) => {
    const created = await ensureDefaultTemplates(ctx);
    return { created, templates: await listTemplates(ctx) };
  },
});

export const dayTemplateList = defineCommand({
  id: "ws.day.template.list",
  summary: "List day templates (blocks of the day, weekdays, quiet hours, nudge rules)",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx): Promise<DayTemplateView[]> => listTemplates(ctx),
});

export const dayTemplateGet = defineCommand({
  id: "ws.day.template.get",
  summary: "Show a day template by id, or the template used on a date (default today)",
  input: z.object({ id: z.string().optional(), date: dateInput.optional() }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<DayTemplateView | null> => {
    if (input.id) return requireTemplate(ctx, input.id);
    return templateForDate(await listTemplates(ctx), input.date ?? todayOf(ctx));
  },
});

export const dayTemplateSet = defineCommand({
  id: "ws.day.template.set",
  summary:
    "Create a day template (no id) or change fields of one (id); a weekday belongs to one template",
  input: z.object({
    id: z.string().optional(),
    name: z.string().trim().min(1).max(80).optional().describe("required when creating"),
    weekdays: weekdaysInput.optional(),
    wakeTime: timeInput.optional(),
    sleepTime: timeInput.optional(),
    morningOffsetMin: z.number().int().min(0).max(180).optional(),
    blocks: z.array(blockInput).max(48).optional(),
    quiet: quietSchema.optional(),
    nudge: nudgeSchema.partial().optional(),
    sortKey: z.string().max(100).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<DayTemplateView> => {
    const all = await listTemplates(ctx);
    const prev = input.id ? await requireTemplate(ctx, input.id) : null;
    const weekdays = input.weekdays
      ? [...new Set(input.weekdays)].sort((a, b) => a - b)
      : (prev?.weekdays ?? []);
    assertNoOverlap(all, prev?.id ?? null, weekdays);
    let blocks: DayBlock[] | undefined;
    if (input.blocks) {
      blocks = [];
      for (const b of input.blocks)
        blocks.push({ ...b, id: b.id ?? (await newBlockId(ctx, meta)) });
    }
    validateBlocks(blocks ?? prev?.blocks ?? [], weekdays);
    const nudge = nudgeSchema.parse({ ...(prev?.nudge ?? {}), ...(input.nudge ?? {}) });
    const { dayTemplates } = repos(ctx);
    if (!prev) {
      if (!input.name) throw new WorkspaceError("invalid", "name is required for a new template");
      const wakeTime = input.wakeTime ?? "08:00";
      const sleepTime = input.sleepTime ?? "23:30";
      const values: NewRow<typeof wsDayTemplate> = {
        name: input.name,
        weekdaysJson: JSON.stringify(weekdays),
        wakeTime,
        sleepTime,
        morningOffsetMin: input.morningOffsetMin ?? 10,
        blocksJson: JSON.stringify(blocks ?? []),
        quietJson: JSON.stringify(input.quiet ?? { start: sleepTime, end: wakeTime }),
        nudgeJson: JSON.stringify(nudge),
        sortKey: input.sortKey ?? "",
      };
      const id = await proposalRowId(meta);
      if (id) {
        const existing = await rawTemplate(ctx, id);
        if (existing) return toTemplateView(existing);
        values.id = id;
      }
      return toTemplateView(await dayTemplates.insert(values));
    }
    const patch: Partial<NewRow<typeof wsDayTemplate>> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.weekdays !== undefined) patch.weekdaysJson = JSON.stringify(weekdays);
    if (input.wakeTime !== undefined) patch.wakeTime = input.wakeTime;
    if (input.sleepTime !== undefined) patch.sleepTime = input.sleepTime;
    if (input.morningOffsetMin !== undefined) patch.morningOffsetMin = input.morningOffsetMin;
    if (blocks) patch.blocksJson = JSON.stringify(blocks);
    if (input.quiet) patch.quietJson = JSON.stringify(input.quiet);
    if (input.nudge) patch.nudgeJson = JSON.stringify(nudge);
    if (input.sortKey !== undefined) patch.sortKey = input.sortKey;
    if (!Object.keys(patch).length) throw new WorkspaceError("invalid", "Nothing to update");
    return toTemplateView((await dayTemplates.update(prev.id, patch)) as Row<typeof wsDayTemplate>);
  },
});

export const dayTemplateDelete = defineCommand({
  id: "ws.day.template.delete",
  summary: "Delete a day template (soft delete); its weekdays get no template",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    await requireTemplate(ctx, input.id);
    await repos(ctx).dayTemplates.remove(input.id);
    return { id: input.id, deleted: true };
  },
});

export const dayTemplateBlockAdd = defineCommand({
  id: "ws.day.template.block.add",
  summary:
    "Add a block (work, focus, gym, meal, sleep, …) to a day template; blocks must not overlap",
  input: z.object({ templateId: z.string(), block: blockInput }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<DayTemplateView> => {
    const t = await requireTemplate(ctx, input.templateId);
    const id = input.block.id ?? (await newBlockId(ctx, meta));
    // Повтор тієї самої пропозиції — блок уже є.
    if (t.blocks.some((b) => b.id === id)) {
      if (input.block.id) throw new WorkspaceError("invalid", `Duplicate block id ${id}`);
      return t;
    }
    return writeBlocks(ctx, t, [...t.blocks, { ...input.block, id }]);
  },
});

export const dayTemplateBlockUpdate = defineCommand({
  id: "ws.day.template.block.update",
  summary: "Change a block of a day template; null clears label/projectIds/nudge/days",
  input: z.object({
    templateId: z.string(),
    blockId: z.string(),
    kind: dayBlockSchema.shape.kind.optional(),
    start: timeInput.optional(),
    end: timeInput.optional(),
    label: z.string().trim().max(80).nullable().optional(),
    projectIds: z.array(z.string().min(1)).max(50).nullable().optional(),
    nudge: z.boolean().nullable().optional(),
    days: z.array(z.number().int().min(1).max(7)).max(7).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayTemplateView> => {
    const t = await requireTemplate(ctx, input.templateId);
    const at = t.blocks.findIndex((b) => b.id === input.blockId);
    if (at < 0) throw new WorkspaceError("not_found", `Block ${input.blockId} not found`);
    const next: DayBlock = { ...(t.blocks[at] as DayBlock) };
    if (input.kind !== undefined) next.kind = input.kind;
    if (input.start !== undefined) next.start = input.start;
    if (input.end !== undefined) next.end = input.end;
    for (const key of ["label", "projectIds", "nudge", "days"] as const) {
      const v = input[key];
      if (v === null) delete next[key];
      else if (v !== undefined) (next as Record<string, unknown>)[key] = v;
    }
    const blocks = [...t.blocks];
    blocks[at] = dayBlockSchema.parse(next);
    return writeBlocks(ctx, t, blocks);
  },
});

export const dayTemplateBlockDelete = defineCommand({
  id: "ws.day.template.block.delete",
  summary: "Remove a block from a day template",
  input: z.object({ templateId: z.string(), blockId: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayTemplateView> => {
    const t = await requireTemplate(ctx, input.templateId);
    if (!t.blocks.some((b) => b.id === input.blockId)) return t;
    return writeBlocks(
      ctx,
      t,
      t.blocks.filter((b) => b.id !== input.blockId),
    );
  },
});

// ── План дня ──────────────────────────────────────────────────────────────

async function readDay(ctx: WorkspaceCtx, date: string): Promise<DayPlanRow | undefined> {
  const id = await dayPlanId(date);
  return ctx.store.db.select().from(wsDayPlan).where(eq(wsDayPlan.id, id)).get();
}

/** Оновити рядок дня або створити його (детермінований id — LWW зливає два пристрої). */
async function patchDay(
  ctx: WorkspaceCtx,
  date: string,
  patch: Partial<NewRow<typeof wsDayPlan>>,
): Promise<DayPlanRow> {
  const { dayPlans } = repos(ctx);
  const id = await dayPlanId(date);
  if (await readDay(ctx, date)) {
    return (await dayPlans.update(id, patch)) as DayPlanRow;
  }
  try {
    return await dayPlans.insert({ id, localDate: date, ...patch });
  } catch (e) {
    if (!(await readDay(ctx, date))) throw e;
    return (await dayPlans.update(id, patch)) as DayPlanRow;
  }
}

export function parseSkip(json: string | undefined | null): string[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export const toPlannerTask = (t: Task): PlannerTask => ({
  id: t.id,
  title: t.title,
  projectId: t.projectId,
  parentId: t.parentId,
  status: t.status,
  priority: t.priority,
  dueLocalDate: t.dueLocalDate,
  dueLocalTime: t.dueLocalDate ? t.dueLocalTime : null,
  estimateMin: t.estimateMin,
  planDate: t.planDate,
  planTime: t.planDate ? t.planTime : null,
  sortKey: t.sortKey,
  createdAt: t.createdAt,
  completedAt: t.completedAt,
});

export interface DayPlanResult extends DayPlan {
  status: "draft" | "accepted";
  acceptedAt: string | null;
  summary: string | null;
  summaryModel: string | null;
  /** Блоки дня змінені окремо від шаблону. */
  customBlocks: boolean;
}

/** Розрахувати план дня з поточних даних (пише лише типові шаблони, якщо їх ще немає). */
export async function computeDay(
  ctx: WorkspaceCtx,
  date: string,
): Promise<{
  plan: DayPlan;
  row: DayPlanRow | undefined;
}> {
  const tz = timeZoneOf(ctx);
  // Перший план на пристрої створює типові шаблони; агент лише читає.
  if (ctx.caller !== "agent") await ensureDefaultTemplates(ctx);
  const row = await readDay(ctx, date);
  const templates = await listTemplates(ctx);
  // Правки дня замінюють лише блоки; тихі години й правила підказок — з шаблону дня тижня.
  const template = templateForDate(templates, date);
  const plan = planDay({
    date,
    timeZone: tz,
    now: ctx.now().getTime(),
    template: template ?? null,
    blocks: row?.blocksJson ? parseBlocks(row.blocksJson) : null,
    skip: parseSkip(row?.skipJson),
    tasks: (await repos(ctx).tasks.list()).map(toPlannerTask),
    sport: await (ctx.sportDay ? ctx.sportDay(date) : readSportDay(ctx, date)),
  });
  return { plan, row };
}

const withRow = (plan: DayPlan, row: DayPlanRow | undefined): DayPlanResult => ({
  ...plan,
  status: row?.status ?? "draft",
  acceptedAt: row?.acceptedAt ?? null,
  summary: row?.summary ?? null,
  summaryModel: row?.summaryModel ?? null,
  customBlocks: Boolean(row?.blocksJson),
});

export const dayPlan = defineCommand({
  id: "ws.day.plan",
  summary:
    "Plan of a day (default today): blocks, tasks placed in time, what doesn't fit and why, nudge moments",
  input: z.object({ date: dateInput.optional().describe("local date, default today") }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<DayPlanResult> => {
    const date = input.date ?? todayOf(ctx);
    // Знімок (`items_json`) — кеш для іншого пристрою: пишемо від користувача / застосунку,
    // лише якщо розрахунок змінився. Агент лише читає (його виклики не стають записами).
    const { plan, row } = await computeDay(ctx, date);
    if (ctx.caller === "agent") return withRow(plan, row);
    const itemsJson = JSON.stringify(plan);
    if (row?.itemsJson === itemsJson && row.templateId === plan.templateId)
      return withRow(plan, row);
    const saved = await patchDay(ctx, date, { itemsJson, templateId: plan.templateId });
    return withRow(plan, saved);
  },
});

export const dayAccept = defineCommand({
  id: "ws.day.accept",
  summary: "Accept the plan of a day (morning «OK»)",
  input: z.object({ date: dateInput.optional() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayPlanResult> => {
    const date = input.date ?? todayOf(ctx);
    const { plan, row } = await computeDay(ctx, date);
    if (row?.status === "accepted") return withRow(plan, row);
    const saved = await patchDay(ctx, date, {
      status: "accepted",
      acceptedAt: ctx.now().toISOString(),
      itemsJson: JSON.stringify(plan),
      templateId: plan.templateId,
    });
    return withRow(plan, saved);
  },
});

export const dayBlocksSet = defineCommand({
  id: "ws.day.blocks.set",
  summary: "Change the blocks of one day only (the template stays); null resets to the template",
  input: z.object({ date: dateInput, blocks: z.array(blockInput).max(48).nullable() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<DayPlanResult> => {
    let blocksJson: string | null = null;
    if (input.blocks) {
      const blocks: DayBlock[] = [];
      for (const b of input.blocks) {
        // Правка одного дня: `days` не діє.
        const { days: _days, ...rest } = b;
        blocks.push({ ...rest, id: b.id ?? (await newBlockId(ctx, meta)) });
      }
      validateBlocks(blocks, []);
      blocksJson = JSON.stringify(blocks);
    }
    const templateId = templateForDate(await listTemplates(ctx), input.date)?.id ?? null;
    const row = await patchDay(ctx, input.date, { blocksJson, templateId });
    const { plan } = await computeDay(ctx, input.date);
    return withRow(plan, row);
  },
});

const openTask = async (ctx: WorkspaceCtx, id: string) => {
  const t = await requireTask(ctx, id);
  if (t.status === "done" || t.status === "cancelled") {
    throw new WorkspaceError("conflict", `Task ${id} is ${t.status}`);
  }
  return t;
};

async function unskip(ctx: WorkspaceCtx, date: string, taskId: string) {
  const row = await readDay(ctx, date);
  const skip = parseSkip(row?.skipJson);
  if (!skip.includes(taskId)) return;
  await patchDay(ctx, date, { skipJson: JSON.stringify(skip.filter((x) => x !== taskId)) });
}

async function setPlan(ctx: WorkspaceCtx, t: Task, planDate: string, planTime: string | null) {
  await unskip(ctx, planDate, t.id);
  if (t.planDate === planDate && t.planTime === planTime) return t;
  return (await repos(ctx).tasks.update(t.id, { planDate, planTime })) as Task;
}

/** Поточний настінний час, округлений до 5 хв униз / вгору. */
function nowLocal(ctx: WorkspaceCtx, offsetMin = 0, up = false) {
  const tz = timeZoneOf(ctx);
  const ms = ctx.now().getTime() + offsetMin * 60_000;
  const step = (up ? 15 : 5) * 60_000;
  const rounded = up ? Math.ceil(ms / step) * step : Math.floor(ms / step) * step;
  return wallOf(rounded, tz);
}

export interface DayMoveResult {
  task: TaskView;
  planDate: string;
  planTime: string | null;
  /** Термін задачі сьогодні, а план — ні: UI показує «термін сьогодні» (термін не змінюється). */
  dueToday: boolean;
}

export const dayMove = defineCommand({
  id: "ws.day.move",
  summary:
    "Move ONE task in the day plan: to tomorrow, to a date, earlier (today, optionally at a time) or later today. Changes only its plan, never the due date",
  input: z.object({
    taskId: z.string(),
    to: z
      .union([z.enum(["tomorrow", "earlier", "later"]), dateInput])
      .describe('"tomorrow" | "earlier" (today) | "later" (today, in ~1 h) | YYYY-MM-DD'),
    time: timeInput.optional().describe("planned start time on the target day"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayMoveResult> => {
    const t = await openTask(ctx, input.taskId);
    const today = todayOf(ctx);
    let date: string;
    let time: string | null = input.time ?? null;
    switch (input.to) {
      case "tomorrow":
        date = addDays(today, 1);
        break;
      case "earlier":
        date = today;
        break;
      case "later": {
        date = today;
        if (!time) {
          const w = nowLocal(ctx, 60, true);
          // Через північ — це вже завтра, без часу.
          if (w.date !== today) date = w.date;
          else time = w.time;
        }
        break;
      }
      default:
        date = input.to;
    }
    const next = await setPlan(ctx, t, date, time);
    return {
      task: toView(next),
      planDate: date,
      planTime: time,
      dueToday: next.dueLocalDate === today && date !== today,
    };
  },
});

export const daySkip = defineCommand({
  id: "ws.day.skip",
  summary: "«Not today»: remove a task from one day's plan (the task stays open)",
  input: z.object({ taskId: z.string(), date: dateInput.optional().describe("default today") }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    await requireTask(ctx, input.taskId);
    const date = input.date ?? todayOf(ctx);
    const row = await readDay(ctx, date);
    const skip = parseSkip(row?.skipJson);
    if (!skip.includes(input.taskId)) {
      skip.push(input.taskId);
      await patchDay(ctx, date, { skipJson: JSON.stringify(skip) });
    }
    return { date, taskId: input.taskId, skip };
  },
});

export const dayUnskip = defineCommand({
  id: "ws.day.unskip",
  summary: "Put a task skipped for a day back into that day's plan",
  input: z.object({ taskId: z.string(), date: dateInput.optional().describe("default today") }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    const date = input.date ?? todayOf(ctx);
    await unskip(ctx, date, input.taskId);
    return { date, taskId: input.taskId, skip: parseSkip((await readDay(ctx, date))?.skipJson) };
  },
});

export const dayPin = defineCommand({
  id: "ws.day.pin",
  summary: 'Pin a task to a time of a day ("now" = current time today)',
  input: z.object({
    taskId: z.string(),
    date: dateInput.optional().describe("default today"),
    time: z.union([timeInput, z.literal("now")]),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayMoveResult> => {
    const t = await openTask(ctx, input.taskId);
    const today = todayOf(ctx);
    let date = input.date ?? today;
    let time: string;
    if (input.time === "now") {
      const w = nowLocal(ctx);
      date = w.date;
      time = w.time;
    } else time = input.time;
    const next = await setPlan(ctx, t, date, time);
    return {
      task: toView(next),
      planDate: date,
      planTime: time,
      dueToday: next.dueLocalDate === today && date !== today,
    };
  },
});

export const dayCompose = defineCommand({
  id: "ws.day.compose",
  summary:
    "Compose the plan of a day in one step: add = tasks planned for it, drop = tasks left out of it (they stay open). Never changes due dates",
  input: z.object({
    date: dateInput,
    add: z.array(z.string().min(1)).max(100).default([]),
    drop: z.array(z.string().min(1)).max(500).default([]),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<DayPlanResult> => {
    const { date } = input;
    const drop = new Set(input.drop.filter((id) => !input.add.includes(id)));
    for (const id of new Set(input.add)) {
      const t = await requireTask(ctx, id);
      // Зроблено, поки складали план, — ставити вже нічого.
      if (t.status === "done" || t.status === "cancelled") continue;
      // Задача, що й так на цей день (зокрема за терміном), лишає свій час.
      if (t.planDate === date || (t.planDate === null && t.dueLocalDate === date)) continue;
      await repos(ctx).tasks.update(t.id, { planDate: date, planTime: null });
    }
    const before = parseSkip((await readDay(ctx, date))?.skipJson);
    const skip = [...before.filter((id) => !input.add.includes(id) && !drop.has(id)), ...drop];
    if (JSON.stringify(skip) !== JSON.stringify(before)) {
      await patchDay(ctx, date, { skipJson: JSON.stringify(skip) });
    }
    const { plan, row } = await computeDay(ctx, date);
    return withRow(plan, row);
  },
});

export const daySummary = defineCommand({
  id: "ws.day.summary",
  summary:
    "Store the explanation of a day plan: text from the host's LLM, or (no text) the template text from numbers",
  input: z.object({
    date: dateInput.optional(),
    text: z.string().trim().min(1).max(1000).optional().describe("LLM text; omitted = template"),
    model: z.string().max(100).optional(),
    language: z.enum(["uk", "en"]).default("uk"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    const date = input.date ?? todayOf(ctx);
    const { plan } = await computeDay(ctx, date);
    const fallback = !input.text;
    const summary = input.text ?? planSummaryText(plan, input.language);
    const summaryModel = input.text ? (input.model ?? null) : null;
    await patchDay(ctx, date, { summary, summaryModel, templateId: plan.templateId });
    return { date, summary, model: summaryModel, fallback };
  },
});

export const dayCommands = [
  daySetup,
  dayTemplateList,
  dayTemplateGet,
  dayTemplateSet,
  dayTemplateDelete,
  dayTemplateBlockAdd,
  dayTemplateBlockUpdate,
  dayTemplateBlockDelete,
  dayPlan,
  dayAccept,
  dayBlocksSet,
  dayMove,
  daySkip,
  dayUnskip,
  dayCompose,
  dayPin,
  daySummary,
];

/** Для UI: хвилини між двома HH:MM (через північ — додатні). */
export const spanMin = (start: string, end: string) =>
  (minutesOf(end) - minutesOf(start) + 1440) % 1440 || 1440;
