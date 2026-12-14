import type { z } from "zod";
import { type AnyCommand, CommandError, inputJsonSchema, type Registry } from "./command";

/**
 * CLI `life`, згенерований з реєстру команд:
 *   life help [група | команда]
 *   life <група> [<об'єкт>] <дія> [--ключ значення ...] [--input '<json>'] [--json] [--yes] [--reason "…"]
 *   life proposals list | apply <id> | reject <id>
 * Без `--yes` змінна команда лише створює пропозицію.
 */

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

interface ParsedArgs {
  path: string[];
  flags: Map<string, string[]>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const path: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (!arg.startsWith("--")) {
      if (flags.size === 0) path.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    let value: string;
    if (eq !== -1) value = arg.slice(eq + 1);
    else if (i + 1 < argv.length && !(argv[i + 1] ?? "").startsWith("--")) value = argv[++i] ?? "";
    else value = "true";
    flags.set(key, [...(flags.get(key) ?? []), value]);
  }
  return { path, flags };
}

const camel = (s: string) => s.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

type Def = { type: string; innerType?: ZodLike; element?: ZodLike };
type ZodLike = { def: Def };

function baseType(schema: ZodLike): ZodLike {
  let s = schema;
  while (["optional", "default", "nullable", "prefault"].includes(s.def.type) && s.def.innerType)
    s = s.def.innerType;
  return s;
}

function coerce(schema: ZodLike | undefined, values: string[]): unknown {
  if (!schema) return values.length === 1 ? values[0] : values;
  const base = baseType(schema);
  const one = (type: string, v: string): unknown => {
    if (type === "number") return Number(v);
    if (type === "boolean") return v !== "false" && v !== "0" && v !== "no";
    if (type === "object" || type === "record") return JSON.parse(v);
    return v;
  };
  if (base.def.type === "array") {
    const el = base.def.element ? baseType(base.def.element).def.type : "string";
    return values.flatMap((v) => v.split(",")).map((v) => one(el, v.trim()));
  }
  return one(base.def.type, values[values.length - 1] ?? "");
}

const RESERVED = new Set(["json", "yes", "reason", "input", "help"]);

function buildInput(
  command: AnyCommand<unknown>,
  flags: Map<string, string[]>,
): Record<string, unknown> {
  const shape = (command.input as z.ZodObject).shape as Record<string, ZodLike>;
  const input: Record<string, unknown> = {};
  const raw = flags.get("input");
  if (raw) Object.assign(input, JSON.parse(raw[raw.length - 1] ?? "{}"));
  for (const [flag, values] of flags) {
    if (RESERVED.has(flag)) continue;
    const key = camel(flag);
    input[key] = coerce(shape[key], values);
  }
  return input;
}

/** Найдовший префікс шляху, що є id команди. */
function findCommand<Ctx>(
  registry: Registry<Ctx>,
  path: string[],
): { command: AnyCommand<Ctx>; rest: string[] } | null {
  for (let n = path.length; n >= 2; n--) {
    const command = registry.get(path.slice(0, n).join("."));
    if (command) return { command, rest: path.slice(n) };
  }
  return null;
}

export function helpText<Ctx>(registry: Registry<Ctx>, topic: string[] = []): string {
  const prefix = topic.join(".");
  const exact = prefix ? registry.get(prefix) : undefined;
  if (exact) {
    const schema = inputJsonSchema(exact);
    const props = (schema.properties ?? {}) as Record<
      string,
      { type?: string; description?: string; enum?: unknown[] }
    >;
    const required = new Set((schema.required as string[] | undefined) ?? []);
    const lines = [
      `life ${exact.id.replaceAll(".", " ")}${exact.mutates ? "   (changes data)" : ""}`,
      "",
      exact.summary,
      "",
    ];
    for (const [key, p] of Object.entries(props)) {
      const flag = `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      const type = p.enum ? p.enum.join("|") : (p.type ?? "json");
      lines.push(
        `  ${flag} <${type}>${required.has(key) ? "  required" : ""}${p.description ? `  ${p.description}` : ""}`,
      );
    }
    lines.push(
      "",
      "Common: --json (machine output), --yes (apply now instead of proposing), --reason \"…\", --input '<json>'",
    );
    return lines.join("\n");
  }
  const matching = registry.commands.filter((c) => !prefix || c.id.startsWith(`${prefix}.`));
  if (matching.length === 0) return `Nothing under "${prefix}". Try \`life help\`.`;
  if (!prefix) {
    const groups = new Map<string, number>();
    for (const c of matching) {
      const g = c.id.split(".")[0] ?? "";
      groups.set(g, (groups.get(g) ?? 0) + 1);
    }
    return [
      "life — one CLI for every LifeOS app.",
      "",
      ...[...groups].map(
        ([g, n]) => `  ${g.padEnd(12)} ${n} command${n === 1 ? "" : "s"}   (life help ${g})`,
      ),
      "  proposals    list | apply <id> | reject <id>",
      "",
      "Changing commands only create a proposal unless --yes is given.",
    ].join("\n");
  }
  return matching
    .map(
      (c) => `  life ${c.id.replaceAll(".", " ").padEnd(28)} ${c.summary}${c.mutates ? " *" : ""}`,
    )
    .concat(["", "* changes data. `life help <command>` shows its flags."])
    .join("\n");
}

function show(value: unknown, json: boolean): string {
  if (json || typeof value !== "object" || value === null)
    return JSON.stringify(value, null, json ? 2 : 0);
  return JSON.stringify(value, null, 2);
}

/** Виконує `life …`; повертає код виходу. */
export async function runCli<Ctx>(
  argv: string[],
  registry: Registry<Ctx>,
  ctx: Ctx,
  io: CliIo,
): Promise<number> {
  const { path, flags } = parseArgs(argv);
  const json = flags.has("json");
  try {
    if (path.length === 0 || path[0] === "help" || flags.has("help")) {
      io.out(helpText(registry, path[0] === "help" ? path.slice(1) : path));
      return 0;
    }
    if (path[0] === "proposals") {
      const [, action, id] = path;
      if (action === "apply" && id) io.out(show(await registry.apply(id, ctx), json));
      else if (action === "reject" && id) {
        await registry.reject(id);
        io.out(json ? JSON.stringify({ rejected: id }) : `Rejected ${id}`);
      } else {
        const list = await registry.pendingProposals();
        io.out(
          json
            ? JSON.stringify(list, null, 2)
            : list.length === 0
              ? "No proposals."
              : list.map((p) => `${p.id}  ${p.command}  ${p.reason ?? p.summary}`).join("\n"),
        );
      }
      return 0;
    }
    const found = findCommand(registry, path);
    if (!found) {
      io.err(`Unknown command: ${path.join(" ")}\n\n${helpText(registry, path.slice(0, 1))}`);
      return 2;
    }
    const result = await registry.invoke(found.command.id, buildInput(found.command, flags), ctx, {
      caller: "agent",
      confirmed: flags.has("yes"),
      ...(flags.has("reason") ? { reason: flags.get("reason")?.at(-1) ?? "" } : {}),
    });
    if (result.status === "proposed") {
      io.out(
        json
          ? JSON.stringify(result, null, 2)
          : `Proposed ${result.proposal.id} (${result.proposal.command}). The user confirms it in the app or with \`life proposals apply ${result.proposal.id}\`.`,
      );
    } else {
      io.out(show(result.output, json));
    }
    return 0;
  } catch (e) {
    if (e instanceof CommandError) {
      io.err(json ? JSON.stringify({ error: e.code, message: e.message }) : e.message);
      return e.code === "invalid_input" ? 2 : 1;
    }
    io.err(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
