import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  anyRow,
  insertOrExisting,
  PROJECT_STATUSES,
  type Project,
  proposalRowId,
  repos,
  requireProject,
  type TaskView,
  timeZoneOf,
  toView,
  undelete,
  type WorkspaceCtx,
} from "./context";
import { DATE_RE, isValidDate, localDateOf } from "./dates";
import { WorkspaceError } from "./errors";
import { compareTasks } from "./task";

const { wsTask } = schema;

export interface ProjectCounts {
  /** Усі задачі, крім скасованих. */
  total: number;
  done: number;
  /** todo + doing. */
  open: number;
  /** Відкриті з терміном раніше за сьогодні (пояс пристрою). */
  overdue: number;
}

export interface ProjectWithStats extends Project {
  counts: ProjectCounts;
  /** Найближча за терміном відкрита задача (з датою), або null. */
  nextTask: TaskView | null;
  /** Остання зміна проєкту чи будь-якої його задачі (мс UTC) — для сортування «Активність». */
  lastActivityAt: number;
}

const dueDateInput = z
  .string()
  .regex(DATE_RE, "YYYY-MM-DD")
  .refine(isValidDate, "no such date")
  .describe("project deadline, YYYY-MM-DD");

async function withStats(ctx: WorkspaceCtx, projects: Project[]): Promise<ProjectWithStats[]> {
  if (!projects.length) return [];
  const tasks = (await ctx.store.db
    .select()
    .from(wsTask)
    .where(
      and(
        eq(wsTask.isDeleted, false),
        inArray(
          wsTask.projectId,
          projects.map((p) => p.id),
        ),
      ),
    )
    .all()) as (typeof wsTask.$inferSelect)[];
  const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
  return projects.map((p) => {
    const all = tasks.filter((t) => t.projectId === p.id);
    const own = all.filter((t) => t.status !== "cancelled");
    const open = own.filter((t) => t.status === "todo" || t.status === "doing");
    const next = open.filter((t) => t.dueLocalDate).sort((a, b) => compareTasks(a, b, "due"))[0];
    return {
      ...p,
      counts: {
        total: own.length,
        done: own.filter((t) => t.status === "done").length,
        open: open.length,
        overdue: open.filter((t) => t.dueLocalDate !== null && t.dueLocalDate < today).length,
      },
      nextTask: next ? toView(next) : null,
      lastActivityAt: all.reduce((m, t) => Math.max(m, t.updatedAt), p.updatedAt),
    };
  });
}

/** Ключ унікальності назви: без регістру й крайніх пробілів. */
const nameKey = (name: string) => name.trim().toLocaleLowerCase();

/** Назва проєкту унікальна серед не видалених (без регістру); інакше — `duplicate`. */
async function assertUniqueName(ctx: WorkspaceCtx, name: string, exceptId?: string) {
  const key = nameKey(name);
  const clash = (await repos(ctx).projects.list()).find(
    (p) => p.id !== exceptId && nameKey(p.name) === key,
  );
  if (clash) {
    throw new WorkspaceError("duplicate", `A project named "${clash.name}" already exists`);
  }
}

const byOrder = (a: Project, b: Project) =>
  a.sortKey.localeCompare(b.sortKey) ||
  a.createdAt - b.createdAt ||
  a.name.localeCompare(b.name, "uk");

export const projectAdd = defineCommand({
  id: "ws.project.add",
  summary: "Create a project",
  input: z.object({
    name: z.string().trim().min(1).max(120),
    goal: z.string().max(2000).optional(),
    status: z.enum(PROJECT_STATUSES).default("active"),
    notesFolder: z.string().max(500).optional().describe("notes folder relative to the vault"),
    icon: z.string().max(40).optional(),
    dueDate: dueDateInput.optional(),
    sortKey: z.string().max(100).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<Project> => {
    const insert = async (id?: string) => {
      await assertUniqueName(ctx, input.name);
      return repos(ctx).projects.insert({
        ...(id ? { id } : {}),
        name: input.name,
        goal: input.goal ?? null,
        status: input.status,
        notesFolder: input.notesFolder ?? null,
        icon: input.icon ?? null,
        dueDate: input.dueDate ?? null,
        sortKey: input.sortKey ?? "",
      });
    };
    const id = await proposalRowId(meta);
    if (!id) return insert();
    return (await insertOrExisting(ctx, schema.wsProject, id, () => insert(id))).row;
  },
});

export const projectList = defineCommand({
  id: "ws.project.list",
  summary: "List projects with task counts and the next due task",
  input: z.object({
    status: z.enum(PROJECT_STATUSES).optional().describe("default: active and paused"),
    all: z.boolean().default(false).describe("include finished projects"),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<ProjectWithStats[]> => {
    const rows = (await repos(ctx).projects.list())
      .filter((p) => (input.status ? p.status === input.status : input.all || p.status !== "done"))
      .sort(byOrder);
    return withStats(ctx, rows);
  },
});

export const projectGet = defineCommand({
  id: "ws.project.get",
  summary: "Show one project with task counts",
  input: z.object({ id: z.string() }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<ProjectWithStats> => {
    const [p] = await withStats(ctx, [await requireProject(ctx, input.id)]);
    return p as ProjectWithStats;
  },
});

export const projectUpdate = defineCommand({
  id: "ws.project.update",
  summary: "Edit a project (name, goal, status, folder, icon, deadline, order)",
  input: z.object({
    id: z.string(),
    name: z.string().trim().min(1).max(120).optional(),
    goal: z.string().max(2000).nullable().optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    notesFolder: z.string().max(500).nullable().optional(),
    icon: z.string().max(40).nullable().optional(),
    dueDate: dueDateInput.nullable().optional(),
    sortKey: z.string().max(100).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<Project> => {
    await requireProject(ctx, input.id);
    if (input.name !== undefined) await assertUniqueName(ctx, input.name, input.id);
    const { id, ...patch } = input;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (!Object.keys(clean).length) throw new WorkspaceError("invalid", "Nothing to update");
    return (await repos(ctx).projects.update(id, clean)) as Project;
  },
});

export const projectArchive = defineCommand({
  id: "ws.project.archive",
  summary: "Archive a project (status done); its tasks stay",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<Project> => {
    const p = await requireProject(ctx, input.id);
    if (p.status === "done") return p;
    return (await repos(ctx).projects.update(p.id, { status: "done" })) as Project;
  },
});

export interface ProjectDeleteResult {
  id: string;
  tasks: "move" | "delete";
  /** Задачі, яких торкнулося видалення (для `ws.project.restore`). */
  taskIds: string[];
}

export const projectDelete = defineCommand({
  id: "ws.project.delete",
  summary:
    "Delete a project (soft): its tasks move to the inbox or are deleted too; the notes folder stays",
  input: z.object({
    id: z.string(),
    tasks: z
      .enum(["move", "delete"])
      .describe("move = tasks go to the inbox; delete = soft delete"),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<ProjectDeleteResult> => {
    const p = await requireProject(ctx, input.id);
    const { projects, tasks } = repos(ctx);
    const own = await tasks.list(eq(wsTask.projectId, p.id));
    for (const t of own) {
      if (input.tasks === "move") await tasks.update(t.id, { projectId: null });
      else await tasks.remove(t.id);
    }
    await projects.remove(p.id);
    return { id: p.id, tasks: input.tasks, taskIds: own.map((t) => t.id) };
  },
});

export const projectRestore = defineCommand({
  id: "ws.project.restore",
  summary: "Undo ws.project.delete: bring the project back and return or undelete its tasks",
  input: z.object({
    id: z.string(),
    tasks: z.enum(["move", "delete"]),
    taskIds: z.array(z.string()).max(10000).default([]),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx): Promise<ProjectWithStats> => {
    const row = await anyRow(ctx, schema.wsProject, input.id);
    if (!row) throw new WorkspaceError("not_found", `Project ${input.id} not found`);
    if (row.isDeleted) {
      await assertUniqueName(ctx, row.name, row.id);
      await undelete(ctx, schema.wsProject, "ws_project", row.id);
    }
    const { tasks } = repos(ctx);
    for (const id of input.taskIds) {
      const t = await anyRow(ctx, wsTask, id);
      if (!t) continue;
      if (input.tasks === "delete") {
        if (t.isDeleted && t.projectId === row.id) await undelete(ctx, wsTask, "ws_task", id);
      } else if (!t.isDeleted && t.projectId === null) {
        // Лише ті, що досі у «Вхідних» (не перенесені користувачем деінде).
        await tasks.update(id, { projectId: row.id });
      }
    }
    const [p] = await withStats(ctx, [await requireProject(ctx, row.id)]);
    return p as ProjectWithStats;
  },
});
