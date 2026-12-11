import { uuidv7 } from "@study/core";
import { z } from "zod";

/**
 * Одна точка для UI, CLI `life` і агента (docs/port/CONVENTIONS.md, «Команди»).
 * Команда з `mutates: true`, яку викликав агент без підтвердження, нічого не змінює —
 * вона зберігається як пропозиція, і користувач підтверджує її в UI або `life proposals apply`.
 */
export interface Command<Ctx, I extends z.ZodObject = z.ZodObject, O = unknown> {
  /** `<модуль>.<дія>` або `<модуль>.<об'єкт>.<дія>`, напр. `inbox.add`, `finance.tx.add`. */
  id: string;
  /** Одне речення англійською: що робить команда (для `life help` і опису інструмента). */
  summary: string;
  input: I;
  mutates: boolean;
  run(input: z.output<I>, ctx: Ctx): Promise<O>;
}

export function defineCommand<Ctx, I extends z.ZodObject, O>(
  command: Command<Ctx, I, O>,
): Command<Ctx, I, O> {
  if (!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(command.id)) {
    throw new Error(`Bad command id "${command.id}": use module.action in lower case`);
  }
  return command;
}

// biome-ignore lint/suspicious/noExplicitAny: registry stores commands with different inputs and outputs
export type AnyCommand<Ctx> = Command<Ctx, any, any>;

/** Хто викликає команду: людина в UI/терміналі чи агент. */
export type Caller = "user" | "agent";

export interface Proposal {
  id: string;
  command: string;
  summary: string;
  input: unknown;
  createdAt: string;
  /** Пояснення агента, навіщо зміна (показується користувачу). */
  reason?: string;
}

export interface ProposalStore {
  save(p: Proposal): Promise<void>;
  list(): Promise<Proposal[]>;
  get(id: string): Promise<Proposal | null>;
  remove(id: string): Promise<void>;
}

export class MemoryProposalStore implements ProposalStore {
  private readonly items = new Map<string, Proposal>();
  async save(p: Proposal) {
    this.items.set(p.id, p);
  }
  async list() {
    return [...this.items.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  async get(id: string) {
    return this.items.get(id) ?? null;
  }
  async remove(id: string) {
    this.items.delete(id);
  }
}

export type InvokeResult =
  | { status: "done"; output: unknown }
  | { status: "proposed"; proposal: Proposal };

export class CommandError extends Error {
  constructor(
    readonly code: "unknown_command" | "invalid_input" | "unknown_proposal",
    message: string,
    readonly issues?: z.core.$ZodIssue[],
  ) {
    super(message);
  }
}

export interface InvokeOptions {
  caller: Caller;
  /** Агент отримав явне «так» (`--yes`) — змінювати одразу. */
  confirmed?: boolean;
  reason?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export class Registry<Ctx> {
  private readonly byId = new Map<string, AnyCommand<Ctx>>();

  constructor(
    commands: Iterable<AnyCommand<Ctx>>,
    readonly proposals: ProposalStore = new MemoryProposalStore(),
    private readonly clock: () => Date = () => new Date(),
  ) {
    for (const c of commands) {
      if (this.byId.has(c.id)) throw new Error(`Duplicate command ${c.id}`);
      this.byId.set(c.id, c);
    }
  }

  get commands(): AnyCommand<Ctx>[] {
    return [...this.byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  get(id: string): AnyCommand<Ctx> | undefined {
    return this.byId.get(id);
  }

  async invoke(
    id: string,
    rawInput: unknown,
    ctx: Ctx,
    opts: InvokeOptions,
  ): Promise<InvokeResult> {
    const command = this.byId.get(id);
    if (!command)
      throw new CommandError("unknown_command", `Unknown command ${id}. Try \`life help\`.`);
    const parsed = command.input.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new CommandError(
        "invalid_input",
        `${id}: ${z.prettifyError(parsed.error)}`,
        parsed.error.issues,
      );
    }
    if (command.mutates && opts.caller === "agent" && !opts.confirmed) {
      const now = this.clock();
      const proposal: Proposal = {
        id: uuidv7(now.getTime()),
        command: id,
        summary: command.summary,
        input: parsed.data,
        createdAt: now.toISOString(),
        ...(opts.reason ? { reason: opts.reason } : {}),
      };
      await this.proposals.save(proposal);
      return { status: "proposed", proposal };
    }
    return { status: "done", output: await command.run(parsed.data, ctx) };
  }

  /** Користувач погодився: виконати пропозицію й прибрати її. */
  async apply(proposalId: string, ctx: Ctx): Promise<unknown> {
    const p = await this.proposals.get(proposalId);
    if (!p) throw new CommandError("unknown_proposal", `No proposal ${proposalId}`);
    const result = await this.invoke(p.command, p.input, ctx, { caller: "user" });
    await this.proposals.remove(p.id);
    return result.status === "done" ? result.output : undefined;
  }

  async reject(proposalId: string): Promise<void> {
    if (!(await this.proposals.get(proposalId))) {
      throw new CommandError("unknown_proposal", `No proposal ${proposalId}`);
    }
    await this.proposals.remove(proposalId);
  }

  /** Інструменти для function calling у чаті агента. */
  toolDefinitions(prefix?: string): ToolDefinition[] {
    return this.commands
      .filter((c) => !prefix || c.id === prefix || c.id.startsWith(`${prefix}.`))
      .map((c) => ({
        name: c.id.replaceAll(".", "__").replaceAll("-", "_"),
        description: c.mutates ? `${c.summary} (changes data; the user confirms it)` : c.summary,
        input_schema: inputJsonSchema(c),
      }));
  }

  /** Команда за іменем інструмента з `toolDefinitions`. */
  fromToolName(name: string): AnyCommand<Ctx> | undefined {
    return this.commands.find((c) => c.id.replaceAll(".", "__").replaceAll("-", "_") === name);
  }
}

export function inputJsonSchema(c: AnyCommand<unknown>): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(c.input, { io: "input" }) as Record<
    string,
    unknown
  >;
  return schema;
}
