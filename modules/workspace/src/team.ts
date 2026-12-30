import { defineCommand } from "@study/commands";
import { createRepository, type Row, schema } from "@study/db";
import { z } from "zod";
import { proposalRowId, type WorkspaceCtx } from "./context";
import { WorkspaceError } from "./errors";

/**
 * Команда агентів (`agent_profile`): спеціалізовані помічники зі своєю інструкцією й кольором
 * фігурки. Головна Іскра — не рядок таблиці. Створити агента може власник або Іскра пропозицією.
 */
export const AGENT_COLORS = [
  "blue",
  "red",
  "yellow",
  "green",
  "violet",
  "pink",
  "cyan",
  "orange",
] as const;
export const AGENT_SHAPES = [
  "star",
  "circle",
  "square",
  "diamond",
  "rectangle",
  "triangle",
] as const;
export type AgentShape = (typeof AGENT_SHAPES)[number];
export type AgentColor = (typeof AGENT_COLORS)[number];
export type AgentProfile = Row<typeof schema.agentProfile>;

const fields = {
  name: z.string().trim().min(1).max(40),
  color: z.enum(AGENT_COLORS),
  shape: z.enum(AGENT_SHAPES),
  role: z.string().trim().max(120).describe("one line: what this agent is for"),
  instructions: z
    .string()
    .trim()
    .max(4000)
    .describe("how the agent should think and answer; its character and speciality"),
};

const repo = (ctx: WorkspaceCtx) => createRepository(ctx.store, schema.agentProfile);

async function requireAgent(ctx: WorkspaceCtx, id: string): Promise<AgentProfile> {
  const row = await repo(ctx).get(id);
  if (!row) throw new WorkspaceError("not_found", `Agent ${id} not found`);
  return row;
}

export const agentList = defineCommand({
  id: "ws.agent.list",
  summary: "The team of specialised agents",
  mutates: false,
  input: z.object({}),
  run: async (_i, ctx: WorkspaceCtx): Promise<AgentProfile[]> =>
    (await repo(ctx).list()).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
});

export const agentAdd = defineCommand({
  id: "ws.agent.add",
  summary: "Create a specialised agent for the team (name, colour, role, instructions)",
  mutates: true,
  input: z.object({
    name: fields.name,
    color: fields.color.default("violet"),
    shape: fields.shape.default("circle"),
    role: fields.role.default(""),
    instructions: fields.instructions.default(""),
  }),
  run: async (i, ctx: WorkspaceCtx, meta): Promise<AgentProfile> => {
    const id = await proposalRowId(meta);
    return repo(ctx).insert({ ...i, ...(id ? { id } : {}) });
  },
});

export const agentUpdate = defineCommand({
  id: "ws.agent.update",
  summary: "Change a team agent",
  mutates: true,
  input: z.object({
    id: z.string().min(1),
    name: fields.name.optional(),
    color: fields.color.optional(),
    shape: fields.shape.optional(),
    role: fields.role.optional(),
    instructions: fields.instructions.optional(),
  }),
  run: async ({ id, ...patch }, ctx: WorkspaceCtx): Promise<AgentProfile> => {
    await requireAgent(ctx, id);
    const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    return (await repo(ctx).update(id, set)) as AgentProfile;
  },
});

export const agentDelete = defineCommand({
  id: "ws.agent.delete",
  summary: "Remove a team agent; its conversations go back to the main agent",
  mutates: true,
  input: z.object({ id: z.string().min(1) }),
  run: async ({ id }, ctx: WorkspaceCtx): Promise<{ id: string }> => {
    await requireAgent(ctx, id);
    await repo(ctx).remove(id);
    return { id };
  },
});

export const teamCommands = [agentList, agentAdd, agentUpdate, agentDelete];
