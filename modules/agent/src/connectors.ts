import { defineCommand } from "@study/commands";
import { z } from "zod";
import { AgentError } from "./errors";

/**
 * Конектори до інших програм: MCP-сервер (за адресою або локальний процес) і CLI-програма.
 * Налаштування живуть лише на цьому пристрої (не синхронізуються), токени — у системному сховищі.
 * Читати без підтвердження агент може тільки інструменти з `auto`; решта — пропозиції.
 */
export const CONNECTOR_KINDS = ["mcp-http", "mcp-stdio", "cli"] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

export interface Connector {
  id: string;
  name: string;
  kind: ConnectorKind;
  /** `mcp-http`. */
  url: string;
  /** `mcp-stdio` і `cli`: програма та сталі аргументи (без командного рядка оболонки). */
  command: string;
  args: string[];
  /** Інструменти, дозволені без підтвердження. */
  auto: string[];
  hasToken: boolean;
}

export type ConnectorDraft = Omit<Connector, "hasToken" | "id"> & { id?: string };

export interface ConnectorTool {
  name: string;
  description: string;
  inputSchema: unknown;
}

export interface ConnectorHost {
  /** Локальні процеси й CLI — лише на ПК. */
  readonly processes: boolean;
  list(): Promise<Connector[]>;
  /** `token`: undefined — лишити, "" — прибрати. Хост сам питає дозвіл на нову програму/адресу. */
  save(draft: ConnectorDraft, token?: string): Promise<Connector>;
  remove(id: string): Promise<void>;
  tools(id: string): Promise<ConnectorTool[]>;
  call(id: string, tool: string, args: Record<string, unknown>): Promise<string>;
}

export interface ConnectorCtx {
  connectors?: ConnectorHost;
}

async function find(ctx: ConnectorCtx, ref: string) {
  const host = ctx.connectors;
  const found = (await host?.list())?.find((c) => c.id === ref || c.name === ref);
  if (!host || !found) {
    throw new AgentError("invalid", `No connector "${ref}" on this device`);
  }
  return { host, connector: found };
}

function parseArgs(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {}
  throw new AgentError("invalid", "argsJson must be a JSON object");
}

const callInput = z.object({
  connector: z.string().min(1).describe("connector id or name"),
  tool: z.string().min(1),
  argsJson: z
    .string()
    .max(20_000)
    .default("{}")
    .describe('arguments as a JSON object; for a CLI connector: {"args": ["--flag", "value"]}'),
});

export const connectorList = defineCommand({
  id: "connectors.list",
  summary: "Connected external apps and their tools (auto=true can be read without confirmation)",
  mutates: false,
  input: z.object({ connector: z.string().optional().describe("only this one") }),
  run: async (i, ctx: ConnectorCtx) => {
    const host = ctx.connectors;
    if (!host) return [];
    const all = (await host.list()).filter(
      (c) => !i.connector || c.id === i.connector || c.name === i.connector,
    );
    return Promise.all(
      all.map(async (c) => {
        const base = { id: c.id, name: c.name, kind: c.kind };
        try {
          const tools = await host.tools(c.id);
          return { ...base, tools: tools.map((t) => ({ ...t, auto: c.auto.includes(t.name) })) };
        } catch (e) {
          return { ...base, tools: [], error: String(e).slice(0, 300) };
        }
      }),
    );
  },
});

export const connectorRead = defineCommand({
  id: "connectors.read",
  summary: "Run a connector tool that the user allowed without confirmation (auto=true)",
  mutates: false,
  input: callInput,
  run: async (i, ctx: ConnectorCtx) => {
    const { host, connector } = await find(ctx, i.connector);
    if (!connector.auto.includes(i.tool)) {
      throw new AgentError(
        "policy",
        "This tool needs confirmation: use connectors.call so the user can approve it",
      );
    }
    return { result: await host.call(connector.id, i.tool, parseArgs(i.argsJson)) };
  },
});

export const connectorCall = defineCommand({
  id: "connectors.call",
  summary: "Run any connector tool; becomes a proposal that the user confirms",
  mutates: true,
  input: callInput,
  run: async (i, ctx: ConnectorCtx) => {
    const { host, connector } = await find(ctx, i.connector);
    return { result: await host.call(connector.id, i.tool, parseArgs(i.argsJson)) };
  },
});

export const connectorCommands = [connectorList, connectorRead, connectorCall];
