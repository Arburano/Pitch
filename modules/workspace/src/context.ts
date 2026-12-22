import { proposalObjectId, type RunMeta } from "@study/commands";
import { uuidv7 } from "@study/core";
import { createRepository, type LocalStore, META, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { assertTimeZone, deviceTimeZone, isValidDate, zonedToUtc } from "./dates";
import { WorkspaceError } from "./errors";
import type { SportDay } from "./planner";
import { parseReminders } from "./reminders";

export interface WorkspaceCtx {
  store: LocalStore;
  now(): Date;
  /** IANA-пояс для дат задач і «сьогодні»; типово — пояс пристрою. Тести передають явно. */
  timeZone?: string;
  /**
   * Хто виконує команду. Хост ставить `"agent"`, коли виконує дію агента (і `--yes`, і
   * підтверджену пропозицію) — тоді створені задачі мають `source = "agent"`.
   * `Registry` не передає caller у `run`, тому це поле контексту.
   */
  caller?: "user" | "agent";
  /**
   * Тренування з Sport на дату: планувальник ставить блок `gym` замість шаблонного. Типово —
   * `readSportDay` (синхронізовані `sp_*`); власна функція — для тестів.
   */
  sportDay?(date: string): Promise<SportDay | null>;
}

export type Project = Row<typeof schema.wsProject>;
export type Task = Row<typeof schema.wsTask>;
export type TimeEntry = Row<typeof schema.wsTimeEntry>;

export const PROJECT_STATUSES = ["active", "paused", "done"] as const;
export const TASK_STATUSES = ["todo", "doing", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const LINK_KINDS = ["note", "archive", "finance"] as const;

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}
export interface TaskLink {
  kind: (typeof LINK_KINDS)[number];
  ref: string;
  title: string;
}

/** Рядок `ws_task` з розібраними JSON-полями — те, що повертають команди. */
export type TaskView = Omit<Task, "remindersJson" | "checklistJson" | "linksJson"> & {
  reminders: number[];
  checklist: ChecklistItem[];
  links: TaskLink[];
};

export const repos = (ctx: WorkspaceCtx) => ({
  projects: createRepository(ctx.store, schema.wsProject),
  tasks: createRepository(ctx.store, schema.wsTask),
  timeEntries: createRepository(ctx.store, schema.wsTimeEntry),
  checkins: createRepository(ctx.store, schema.wsCheckin),
  dayTemplates: createRepository(ctx.store, schema.wsDayTemplate),
  dayPlans: createRepository(ctx.store, schema.wsDayPlan),
});

/**
 * Id `n`-го рядка, який створює застосування пропозиції (`meta.proposalId`), — детермінований,
 * щоб повтор (подвійний клік, другий пристрій до синку) не дублював, а LWW зливав рядки.
 * Без пропозиції — undefined (звичайний UUIDv7 репозиторію).
 */
export const proposalRowId = (meta: RunMeta | undefined, n = 0): Promise<string> | undefined =>
  meta?.proposalId ? proposalObjectId(meta.proposalId, n) : undefined;

type WsTable = typeof schema.wsProject | typeof schema.wsTask | typeof schema.wsTimeEntry;

/** Рядок за id разом із м'яко видаленими (для ідемпотентного створення з пропозиції). */
export async function anyRow<T extends WsTable>(
  ctx: WorkspaceCtx,
  table: T,
  id: string,
): Promise<Row<T> | undefined> {
  return (await ctx.store.db
    .select()
    .from(table as typeof schema.wsTask)
    .where(eq((table as typeof schema.wsTask).id, id))
    .get()) as Row<T> | undefined;
}

/**
 * Вставити з явним id або повернути наявний рядок (вже створений тією самою пропозицією,
 * зокрема паралельним викликом, що встиг першим — PRIMARY KEY).
 */
export async function insertOrExisting<T extends WsTable>(
  ctx: WorkspaceCtx,
  table: T,
  id: string,
  insert: () => Promise<Row<T>>,
): Promise<{ row: Row<T>; created: boolean }> {
  const before = await anyRow(ctx, table, id);
  if (before) return { row: before, created: false };
  try {
    return { row: await insert(), created: true };
  } catch (e) {
    const row = await anyRow(ctx, table, id);
    if (row) return { row, created: false };
    throw e;
  }
}

/**
 * Повернути м'яко видалений рядок (скасування видалення проєкту): `is_deleted = 0` з новим rev,
 * рядком у sync_outbox і станом годинника в одній транзакції — як запис репозиторію (LWW:
 * інший пристрій отримає відновлення, бо rev новіший за видалення). Репозиторій `packages/db`
 * сервісні колонки не патчить, тому запис тут. Повертає false, якщо рядка немає.
 */
export async function undelete(
  ctx: WorkspaceCtx,
  table: typeof schema.wsProject | typeof schema.wsTask,
  name: "ws_project" | "ws_task",
  id: string,
): Promise<boolean> {
  const t = table as typeof schema.wsTask;
  const { db } = ctx.store;
  const row = await db.select({ id: t.id }).from(t).where(eq(t.id, id)).get();
  if (!row) return false;
  const rev = ctx.store.clock.tick();
  await db.batch([
    db
      .update(t)
      .set({ isDeleted: false, updatedAt: ctx.store.now(), rev, deviceId: ctx.store.deviceId })
      .where(eq(t.id, id)),
    db.insert(schema.syncOutbox).values({ tableName: name, rowId: id, rev }),
    db
      .insert(schema.localMeta)
      .values({ key: META.hlc, value: rev })
      .onConflictDoUpdate({
        target: schema.localMeta.key,
        set: { value: rev, updatedAt: ctx.store.now() },
      }),
  ]);
  return true;
}

export const timeZoneOf = (ctx: WorkspaceCtx) => assertTimeZone(ctx.timeZone ?? deviceTimeZone());

function parseArray(json: string): unknown[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    // Битий JSON з іншого пристрою — показуємо порожній список, рядок не губимо.
    return [];
  }
}

export const checklistItemSchema = z.object({
  id: z.string().min(1).optional(),
  text: z.string().trim().min(1).max(500),
  done: z.boolean().default(false),
});
export const linkSchema = z.object({
  kind: z.enum(LINK_KINDS),
  ref: z.string().min(1).max(2000),
  title: z.string().max(300).default(""),
});

export function toView(t: Task): TaskView {
  const { remindersJson, checklistJson, linksJson, ...rest } = t;
  return {
    ...rest,
    reminders: parseReminders(remindersJson),
    checklist: parseArray(checklistJson).flatMap((x) => {
      const p = checklistItemSchema.safeParse(x);
      return p.success && p.data.id
        ? [{ id: p.data.id, text: p.data.text, done: p.data.done }]
        : [];
    }),
    links: parseArray(linksJson).flatMap((x) => {
      const p = linkSchema.safeParse(x);
      return p.success ? [p.data] : [];
    }),
  };
}

export function checklistJson(
  items: readonly { id?: string | undefined; text: string; done: boolean }[],
  now: number,
): string {
  return JSON.stringify(
    items.map((i) => ({ id: i.id ?? uuidv7(now), text: i.text, done: i.done })),
  );
}

export interface DueFields {
  dueLocalDate: string | null;
  dueLocalTime: string | null;
  timeZone: string | null;
  dueAt: string | null;
}

/**
 * Термін задачі з дати (YYYY-MM-DD) і необов'язкового часу (HH:MM) у поясі `timeZone`.
 * `due_at` — UTC ISO: для задачі з часом — сам момент, для «весь день» — початок дня
 * (00:00 місцевого). Нагадування «весь день» рахуються від 09:00 (див. reminders.ts).
 */
export function resolveDue(date: string | null, time: string | null, timeZone: string): DueFields {
  if (!date) {
    if (time) throw new WorkspaceError("invalid", "dueTime needs dueDate");
    return { dueLocalDate: null, dueLocalTime: null, timeZone: null, dueAt: null };
  }
  if (!isValidDate(date)) throw new WorkspaceError("invalid", `Bad date "${date}"`);
  return {
    dueLocalDate: date,
    dueLocalTime: time,
    timeZone,
    dueAt: new Date(zonedToUtc(date, time, timeZone)).toISOString(),
  };
}

export async function requireProject(ctx: WorkspaceCtx, id: string): Promise<Project> {
  const p = await repos(ctx).projects.get(id);
  if (!p) throw new WorkspaceError("not_found", `Project ${id} not found`);
  return p;
}

export async function requireTask(ctx: WorkspaceCtx, id: string): Promise<Task> {
  const t = await repos(ctx).tasks.get(id);
  if (!t) throw new WorkspaceError("not_found", `Task ${id} not found`);
  return t;
}

/** Слаг для зіставлення `#тегу` з назвою проєкту: без регістру, діакритики й розділювачів. */
export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/['’ʼ`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}
