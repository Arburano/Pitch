import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  insertOrExisting,
  PROJECT_STATUSES,
  type Project,
  proposalRowId,
  repos,
  requireProject,
  type TaskView,
  toView,
  type WorkspaceCtx,
} from "./context";
import { DATE_RE, isValidDate } from "./dates";
import { WorkspaceError } from "./errors";
import { compareTasks } from "./task";

const { wsTask } = schema;

export interface ProjectCounts {
  /** Усі задачі, крім скасованих. */
  total: number;
  done: number;
  /** todo + doing. */
  open: number;
}

export interface ProjectWithStats extends Project {
  counts: ProjectCounts;
  /** Найближча за терміном відкрита задача (з датою), або null. */
  nextTask: TaskView | null;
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
  return projects.map((p) => {
    const own = tasks.filter((t) => t.projectId === p.id && t.status !== "cancelled");
    const open = own.filter((t) => t.status === "todo" || t.status === "doing");
    const next = open.filter((t) => t.dueLocalDate).sort((a, b) => compareTasks(a, b, "due"))[0];
    return {
      ...p,
      counts: {
        total: own.length,
        done: own.filter((t) => t.status === "done").length,
        open: open.length,
      },
      nextTask: next ? toView(next) : null,
    };
  });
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
    const insert = (id?: string) =>
      repos(ctx).projects.insert({
        ...(id ? { id } : {}),
        name: input.name,
        goal: input.goal ?? null,
        status: input.status,
        notesFolder: input.notesFolder ?? null,
        icon: input.icon ?? null,
        dueDate: input.dueDate ?? null,
        sortKey: input.sortKey ?? "",
      });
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
