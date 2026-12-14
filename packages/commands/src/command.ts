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
  /**
   * `meta.caller` — хто викликав (для агента в простому об'єкті-контексті ще й `ctx.caller`,
   * див. `Registry.invoke`). Старі команди третій аргумент ігнорують.
   */
  run(input: z.output<I>, ctx: Ctx, meta?: RunMeta): Promise<O>;
}

/** Відомості про виклик, які `Registry` передає в `run`. */
export interface RunMeta {
  caller: Caller;
  /** Пропозиція, яку зараз застосовує користувач. */
  proposalId?: string;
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

export type ProposalStatus = "pending" | "applied" | "rejected";

export interface Proposal {
  id: string;
  command: string;
  summary: string;
  input: unknown;
  createdAt: string;
  /** Пояснення агента, навіщо зміна (показується користувачу). */
  reason?: string;
  /** Немає — `pending` (сховища без статусу просто видаляють вирішені). */
  status?: ProposalStatus;
  /** UTC ISO 8601, коли користувач вирішив. */
  decidedAt?: string;
  /** Вихід команди після `apply`. */
  result?: unknown;
  /** Примітка до рішення (`ProposalDecision.note`). */
  decisionNote?: string;
}

export interface ProposalDecision {
  status: "applied" | "rejected";
  decidedAt: string;
  result?: unknown;
  /** Чому так вирішено без користувача, напр. `policy` (команда поза політикою агента). */
  note?: string;
}

/**
 * Сховище пропозицій. Без `decide` вирішена пропозиція видаляється (`remove`) — так працюють
 * пам'ять і файли CLI. Зі `decide` вона лишається зі статусом (історія «Рішення», синк між пристроями).
 */
export interface ProposalStore {
  save(p: Proposal): Promise<void>;
  list(): Promise<Proposal[]>;
  get(id: string): Promise<Proposal | null>;
  remove(id: string): Promise<void>;
  /** Вирішену пропозицію не перезаписує (no-op, якщо вона вже не `pending`). */
  decide?(id: string, decision: ProposalDecision): Promise<void>;
}

/** Злиття статусів з різних пристроїв: applied > rejected > pending. */
export const PROPOSAL_STATUS_RANK: Record<ProposalStatus, number> = {
  pending: 0,
  rejected: 1,
  applied: 2,
};

/** Найбільший вхід пропозиції (символів JSON): більше — `proposal_too_large`. */
export const MAX_PROPOSAL_INPUT_CHARS = 20_000;

export const isPending = (p: Proposal): boolean => (p.status ?? "pending") === "pending";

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
    readonly code:
      | "unknown_command"
      | "invalid_input"
      | "unknown_proposal"
      | "proposal_decided"
      | "proposal_too_large",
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
  /** Внутрішнє: `apply` виконує цю пропозицію. */
  proposalId?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export class Registry<Ctx> {
  private readonly byId = new Map<string, AnyCommand<Ctx>>();
  private readonly applying = new Map<string, Promise<unknown>>();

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
      const size = JSON.stringify(parsed.data ?? {}).length;
      if (size > MAX_PROPOSAL_INPUT_CHARS) {
        throw new CommandError(
          "proposal_too_large",
          `${id}: input is ${size} characters; a proposal takes at most ${MAX_PROPOSAL_INPUT_CHARS}`,
        );
      }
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
    const meta: RunMeta = {
      caller: opts.caller,
      ...(opts.proposalId ? { proposalId: opts.proposalId } : {}),
    };
    return {
      status: "done",
      output: await command.run(parsed.data, withCaller(ctx, opts.caller), meta),
    };
  }

  /** Пропозиції, які ще чекають рішення користувача. */
  async pendingProposals(): Promise<Proposal[]> {
    return (await this.proposals.list()).filter(isPending);
  }

  private async pending(proposalId: string): Promise<Proposal> {
    const p = await this.proposals.get(proposalId);
    if (!p) throw new CommandError("unknown_proposal", `No proposal ${proposalId}`);
    if (!isPending(p)) {
      throw new CommandError("proposal_decided", `Proposal ${proposalId} is already ${p.status}`);
    }
    return p;
  }

  /**
   * Користувач погодився: виконати пропозицію від імені агента (`caller: "agent"`, підтверджено —
   * модулі бачать `ctx.caller === "agent"`, напр. задачі отримують `source = "agent"`) і
   * позначити її `applied` (або прибрати, якщо сховище без статусів).
   */
  async apply(proposalId: string, ctx: Ctx): Promise<unknown> {
    // Подвійний клік: той самий id, поки перший виклик триває, — той самий проміс.
    const running = this.applying.get(proposalId);
    if (running) return running;
    const task = this.applyOnce(proposalId, ctx).finally(() => this.applying.delete(proposalId));
    this.applying.set(proposalId, task);
    return task;
  }

  private async applyOnce(proposalId: string, ctx: Ctx): Promise<unknown> {
    // Перечитати безпосередньо перед виконанням: інший виклик/пристрій міг уже вирішити.
    const p = await this.pending(proposalId);
    const result = await this.invoke(p.command, p.input, ctx, {
      caller: "agent",
      confirmed: true,
      proposalId: p.id,
    });
    const output = result.status === "done" ? result.output : undefined;
    if (this.proposals.decide) {
      await this.proposals.decide(p.id, {
        status: "applied",
        decidedAt: this.clock().toISOString(),
        ...(output === undefined ? {} : { result: output }),
      });
    } else await this.proposals.remove(p.id);
    return output;
  }

  async reject(proposalId: string): Promise<void> {
    const p = await this.pending(proposalId);
    if (this.proposals.decide) {
      await this.proposals.decide(p.id, {
        status: "rejected",
        decidedAt: this.clock().toISOString(),
      });
    } else await this.proposals.remove(p.id);
  }

  /** Інструменти для function calling у чаті агента. */
  toolDefinitions(prefix?: string): ToolDefinition[] {
    return this.commands
      .filter((c) => !prefix || c.id === prefix || c.id.startsWith(`${prefix}.`))
      .map((c) => ({
        name: toolName(c.id),
        description: c.mutates ? `${c.summary} (changes data; the user confirms it)` : c.summary,
        input_schema: inputJsonSchema(c),
      }));
  }

  /** Команда за іменем інструмента з `toolDefinitions`. */
  fromToolName(name: string): AnyCommand<Ctx> | undefined {
    return this.commands.find((c) => toolName(c.id) === name);
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * Контекст для `run`: для агента в простому об'єкті ставить `caller: "agent"` (копія, оригінал
 * не змінюється). Користувацькі виклики й контексти-класи передаються як є.
 */
function withCaller<Ctx>(ctx: Ctx, caller: Caller): Ctx {
  if (caller !== "agent" || !isPlainObject(ctx) || ctx.caller === "agent") return ctx;
  return { ...ctx, caller } as Ctx;
}

/** Ім'я інструмента для function calling (`ws.task.add` → `ws__task__add`). */
export const toolName = (id: string): string => id.replaceAll(".", "__").replaceAll("-", "_");

export function inputJsonSchema(c: AnyCommand<unknown>): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(c.input, { io: "input" }) as Record<
    string,
    unknown
  >;
  return schema;
}
