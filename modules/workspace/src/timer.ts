import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { z } from "zod";
import {
  anyRow,
  insertOrExisting,
  proposalRowId,
  repos,
  requireProject,
  requireTask,
  type TimeEntry,
  timeZoneOf,
  type WorkspaceCtx,
} from "./context";
import { addDays, DATE_RE, isValidDate, zonedToUtc } from "./dates";
import { WorkspaceError } from "./errors";
import { endCheckin } from "./presenceCommands";

export const TIMER_KINDS = ["pomodoro", "stopwatch"] as const;
export type TimerKind = (typeof TIMER_KINDS)[number];

const MIN = 60_000;

const ms = (iso: string | null): number => (iso === null ? Number.NaN : Date.parse(iso));

/** Запис активний (біжить або на паузі), якщо `ended_at` порожній. */
export const isActive = (e: Pick<TimeEntry, "endedAt">) => e.endedAt === null;

/**
 * Активний час запису, мс: (ended_at ?? now) − started_at − paused_ms − (paused_at ? now − paused_at : 0).
 * Ніколи не від'ємний; биті дати (з іншого пристрою) дають 0.
 */
export function elapsedMs(
  e: Pick<TimeEntry, "startedAt" | "endedAt" | "pausedMs" | "pausedAt">,
  nowMs: number,
): number {
  const start = ms(e.startedAt);
  const end = e.endedAt === null ? nowMs : ms(e.endedAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  const pausedNow = e.endedAt === null && e.pausedAt !== null ? nowMs - ms(e.pausedAt) : 0;
  return Math.max(0, end - start - e.pausedMs - (Number.isNaN(pausedNow) ? 0 : pausedNow));
}

/**
 * Скільки активного часу запису припадає на [fromMs, toMs). Паузи відомі лише сумарно, тож
 * для запису, що перетинає межу, активний час ділиться пропорційно до настінного часу
 * всередині межі; запис цілком у межах дає точне значення.
 */
export function clippedMs(e: TimeEntry, fromMs: number, toMs: number, nowMs: number): number {
  const start = ms(e.startedAt);
  const end = e.endedAt === null ? nowMs : ms(e.endedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  const inside = Math.min(end, toMs) - Math.max(start, fromMs);
  if (inside <= 0) return 0;
  const active = elapsedMs(e, nowMs);
  if (inside >= end - start) return active;
  return (active * inside) / (end - start);
}

export interface TimerView {
  entry: TimeEntry;
  state: "running" | "paused";
  elapsedMs: number;
  /** Для pomodoro: скільки лишилось (0 після закінчення); для секундоміра — null. */
  remainingMs: number | null;
  /** Скільки pomodoro вже працює понад план; 0, якщо не перевищено. */
  overrunMs: number;
  overrun: boolean;
  taskTitle: string | null;
  projectName: string | null;
  /** Скільки ще активних записів (напр. запущених на іншому пристрої до синку). */
  otherActive: number;
}

export interface TimeEntryView extends TimeEntry {
  durationMs: number;
  running: boolean;
}

const entryView = (e: TimeEntry, nowMs: number): TimeEntryView => ({
  ...e,
  durationMs: elapsedMs(e, nowMs),
  running: isActive(e),
});

async function activeEntries(ctx: WorkspaceCtx): Promise<TimeEntry[]> {
  const all = await repos(ctx).timeEntries.list();
  return all
    .filter(isActive)
    .sort(
      (a, b) =>
        ms(b.startedAt) - ms(a.startedAt) || b.createdAt - a.createdAt || b.id.localeCompare(a.id),
    );
}

async function buildView(ctx: WorkspaceCtx, list: TimeEntry[]): Promise<TimerView | null> {
  const entry = list[0];
  if (!entry) return null;
  const nowMs = ctx.now().getTime();
  const elapsed = elapsedMs(entry, nowMs);
  const planned =
    entry.kind === "pomodoro" && entry.plannedMinutes ? entry.plannedMinutes * MIN : null;
  const task = entry.taskId ? await repos(ctx).tasks.get(entry.taskId) : undefined;
  const project = entry.projectId ? await repos(ctx).projects.get(entry.projectId) : undefined;
  return {
    entry,
    state: entry.pausedAt === null ? "running" : "paused",
    elapsedMs: elapsed,
    remainingMs: planned === null ? null : Math.max(0, planned - elapsed),
    overrunMs: planned === null ? 0 : Math.max(0, elapsed - planned),
    overrun: planned !== null && elapsed > planned,
    taskTitle: task?.title ?? null,
    projectName: project?.name ?? null,
    otherActive: list.length - 1,
  };
}

/** Закрити запис на момент `nowMs`; відкрита пауза вливається в `paused_ms`. */
async function finish(ctx: WorkspaceCtx, e: TimeEntry, nowMs: number, note?: string) {
  const pausedExtra = e.pausedAt === null ? 0 : Math.max(0, nowMs - ms(e.pausedAt) || 0);
  return repos(ctx).timeEntries.update(e.id, {
    endedAt: new Date(nowMs).toISOString(),
    pausedMs: e.pausedMs + pausedExtra,
    pausedAt: null,
    ...(note !== undefined ? { note } : {}),
  });
}

const sourceOf = (ctx: WorkspaceCtx, s: "user" | "agent" | "quick") =>
  ctx.caller === "agent" ? "agent" : s;

async function resolveLinks(
  ctx: WorkspaceCtx,
  taskId: string | undefined,
  projectId: string | undefined,
): Promise<{ taskId: string | null; projectId: string | null }> {
  let project = projectId ?? null;
  if (taskId) {
    const t = await requireTask(ctx, taskId);
    // Проєкт за замовчуванням — проєкт задачі; явний projectId має перевагу.
    project = projectId ?? t.projectId;
  }
  if (project) await requireProject(ctx, project);
  return { taskId: taskId ?? null, projectId: project };
}

const noteInput = z.string().max(2000);
const sourceInput = z.enum(["user", "agent", "quick"]).default("user");

export const timerStart = defineCommand({
  id: "ws.timer.start",
  summary:
    "Start a pomodoro (25/50/custom minutes) or stopwatch on a task and/or project; stops this device's running timer first",
  input: z.object({
    taskId: z.string().optional(),
    projectId: z.string().optional().describe("default: the task's project"),
    kind: z.enum(TIMER_KINDS).default("pomodoro"),
    minutes: z
      .number()
      .int()
      .min(1)
      .max(600)
      .default(25)
      .describe("pomodoro length, 25 or 50 or custom"),
    note: noteInput.optional(),
    source: sourceInput,
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<TimerView> => {
    const id = await proposalRowId(meta);
    const existing = id ? await anyRow(ctx, schema.wsTimeEntry, id) : undefined;
    if (existing) {
      // Пропозицію вже застосовано: не зупиняти нічого вдруге, показати той самий запис.
      const others = (await activeEntries(ctx)).filter((e) => e.id !== existing.id);
      return (await buildView(ctx, [existing, ...others])) as TimerView;
    }
    const links = await resolveLinks(ctx, input.taskId, input.projectId);
    const nowMs = ctx.now().getTime();
    // Лише записи цього пристрою: чужі активні (ще не синкнуті) не чіпаємо — їх покаже otherActive.
    for (const e of await activeEntries(ctx)) {
      if (e.deviceId === ctx.store.deviceId) await finish(ctx, e, nowMs);
    }
    // Почав працювати — відпочинок закінчився; «Не турбувати» діє далі.
    await endCheckin(ctx, "app", ["rest"]);
    await repos(ctx).timeEntries.insert({
      ...(id ? { id } : {}),
      ...links,
      kind: input.kind,
      plannedMinutes: input.kind === "pomodoro" ? input.minutes : null,
      startedAt: new Date(nowMs).toISOString(),
      endedAt: null,
      pausedMs: 0,
      pausedAt: null,
      note: input.note ?? null,
      source: sourceOf(ctx, input.source),
    });
    const view = await buildView(ctx, await activeEntries(ctx));
    if (!view) throw new WorkspaceError("conflict", "Timer was not created");
    return view;
  },
});

async function requireCurrent(ctx: WorkspaceCtx): Promise<TimeEntry> {
  // Prefer this device's own active entry; fall back to the newest one (e.g. started elsewhere).
  const active = await activeEntries(ctx);
  const e = active.find((a) => a.deviceId === ctx.store.deviceId) ?? active[0];
  if (!e) throw new WorkspaceError("not_found", "No active timer");
  return e;
}

export const timerPause = defineCommand({
  id: "ws.timer.pause",
  summary: "Pause the active timer",
  input: z.object({}),
  mutates: true,
  run: async (_input, ctx: WorkspaceCtx): Promise<TimerView> => {
    const e = await requireCurrent(ctx);
    if (e.pausedAt !== null) throw new WorkspaceError("conflict", "Timer is already paused");
    await repos(ctx).timeEntries.update(e.id, { pausedAt: ctx.now().toISOString() });
    return (await buildView(ctx, await activeEntries(ctx))) as TimerView;
  },
});

export const timerResume = defineCommand({
  id: "ws.timer.resume",
  summary: "Resume the paused timer",
  input: z.object({}),
  mutates: true,
  run: async (_input, ctx: WorkspaceCtx): Promise<TimerView> => {
    const e = await requireCurrent(ctx);
    if (e.pausedAt === null) throw new WorkspaceError("conflict", "Timer is not paused");
    const extra = Math.max(0, ctx.now().getTime() - ms(e.pausedAt) || 0);
    await repos(ctx).timeEntries.update(e.id, { pausedMs: e.pausedMs + extra, pausedAt: null });
    return (await buildView(ctx, await activeEntries(ctx))) as TimerView;
  },
});

export const timerStop = defineCommand({
  id: "ws.timer.stop",
  summary: "Stop the active timer (running or paused), optionally with a note",
  input: z.object({ note: noteInput.optional() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<TimeEntryView> => {
    const e = await requireCurrent(ctx);
    const nowMs = ctx.now().getTime();
    const done = await finish(ctx, e, nowMs, input.note);
    return entryView(done as TimeEntry, nowMs);
  },
});

export const timerCurrent = defineCommand({
  id: "ws.timer.current",
  summary:
    "The active timer: elapsed, remaining (pomodoro), overrun, task title, project name; null if none",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx): Promise<TimerView | null> =>
    buildView(ctx, await activeEntries(ctx)),
});

export const timerList = defineCommand({
  id: "ws.timer.list",
  summary: "List time entries overlapping a date range (local dates), newest first, with durations",
  input: z.object({
    from: z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date").optional(),
    to: z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date").optional(),
    projectId: z.string().optional(),
    taskId: z.string().optional(),
    limit: z.number().int().min(1).max(1000).default(200),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx) => {
    const tz = timeZoneOf(ctx);
    const nowMs = ctx.now().getTime();
    const fromMs = input.from ? dayStart(input.from, tz) : Number.NEGATIVE_INFINITY;
    const toMs = input.to ? dayStart(addDays(input.to, 1), tz) : Number.POSITIVE_INFINITY;
    const rows = (await repos(ctx).timeEntries.list())
      .filter((e) => {
        if (input.projectId && e.projectId !== input.projectId) return false;
        if (input.taskId && e.taskId !== input.taskId) return false;
        const start = ms(e.startedAt);
        const end = e.endedAt === null ? nowMs : ms(e.endedAt);
        return start < toMs && (end > fromMs || (end === start && start >= fromMs));
      })
      .sort((a, b) => ms(b.startedAt) - ms(a.startedAt) || b.id.localeCompare(a.id));
    const entries = rows.slice(0, input.limit).map((e) => entryView(e, nowMs));
    return {
      entries,
      total: rows.length,
      totalMs: rows.reduce((a, e) => a + elapsedMs(e, nowMs), 0),
    };
  },
});

export const timerDelete = defineCommand({
  id: "ws.timer.delete",
  summary: "Delete a time entry (soft delete, synced to other devices)",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx) => {
    if (!(await repos(ctx).timeEntries.get(input.id))) {
      throw new WorkspaceError("not_found", `Time entry ${input.id} not found`);
    }
    await repos(ctx).timeEntries.remove(input.id);
    return { id: input.id, deleted: true };
  },
});

export const timerAdd = defineCommand({
  id: "ws.timer.add",
  summary: "Add a finished time entry manually (start + end, or start + minutes)",
  input: z
    .object({
      taskId: z.string().optional(),
      projectId: z.string().optional().describe("default: the task's project"),
      startedAt: z.iso.datetime({ offset: true }).describe("ISO 8601"),
      endedAt: z.iso.datetime({ offset: true }).optional(),
      minutes: z
        .number()
        .int()
        .min(1)
        .max(24 * 60)
        .optional()
        .describe("alternative to endedAt"),
      kind: z.enum(TIMER_KINDS).default("stopwatch"),
      plannedMinutes: z.number().int().min(1).max(600).optional(),
      note: noteInput.optional(),
      source: sourceInput,
    })
    .refine((v) => (v.endedAt === undefined) !== (v.minutes === undefined), {
      message: "give exactly one of endedAt or minutes",
    }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<TimeEntryView> => {
    const id = await proposalRowId(meta);
    const existing = id ? await anyRow(ctx, schema.wsTimeEntry, id) : undefined;
    if (existing) return entryView(existing, ctx.now().getTime());
    const links = await resolveLinks(ctx, input.taskId, input.projectId);
    const start = Date.parse(input.startedAt);
    const end = input.endedAt ? Date.parse(input.endedAt) : start + (input.minutes as number) * MIN;
    if (!(end > start)) throw new WorkspaceError("invalid", "endedAt must be after startedAt");
    if (end > ctx.now().getTime() + MIN)
      throw new WorkspaceError("invalid", "Entry is in the future");
    const insert = () =>
      repos(ctx).timeEntries.insert({
        ...(id ? { id } : {}),
        ...links,
        kind: input.kind,
        plannedMinutes: input.kind === "pomodoro" ? (input.plannedMinutes ?? 25) : null,
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(end).toISOString(),
        pausedMs: 0,
        pausedAt: null,
        note: input.note ?? null,
        source: sourceOf(ctx, input.source),
      });
    const row = id
      ? (await insertOrExisting(ctx, schema.wsTimeEntry, id, insert)).row
      : await insert();
    return entryView(row, ctx.now().getTime());
  },
});

const dayStart = (date: string, tz: string) => zonedToUtc(date, null, tz);
