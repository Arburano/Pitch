import { type AnyCommand, CommandError, defineCommand, isPending, Registry } from "@study/commands";
import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import type { ChatTurn } from "@study/providers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AgentError, toAgentError } from "./errors";
import { subjectOf } from "./labels";
import { exposedCommands, runAgentTurn } from "./loop";
import {
  catalogOf,
  modelCommands,
  readModelSettings,
  resolveModel,
  switchCandidate,
} from "./models";
import { deviceTimeZone, systemPrompt } from "./prompt";
import { DbProposalStore, type ProposalView } from "./proposals";
import { cleanText } from "./safety";
import {
  type AgentCtx,
  type AgentLanguage,
  type AgentLimits,
  type ContextChip,
  chipSchema,
  DEFAULT_LIMITS,
  type TraceEntry,
} from "./types";

export type Thread = Row<typeof schema.agentThread>;
export type MessageRow = Row<typeof schema.agentMessage>;

/** Повідомлення з розібраними JSON-полями — те, що повертають команди. */
export type Message = Omit<MessageRow, "traceJson" | "proposalIdsJson"> & {
  trace: TraceEntry[];
  proposalIds: string[];
};

const repos = (store: LocalStore) => ({
  threads: createRepository(store, schema.agentThread),
  messages: createRepository(store, schema.agentMessage),
});

const langOf = (ctx: AgentCtx): AgentLanguage => ctx.language ?? "uk";
const limitsOf = (ctx: AgentCtx): AgentLimits => ({ ...DEFAULT_LIMITS, ...ctx.limits });

function parseArray<T>(json: string): T[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    // Битий JSON з іншого пристрою — без рядків активності, повідомлення не губимо.
    return [];
  }
}

export function toMessage(m: MessageRow): Message {
  const { traceJson, proposalIdsJson, ...rest } = m;
  return {
    ...rest,
    trace: parseArray<TraceEntry>(traceJson),
    proposalIds: parseArray<string>(proposalIdsJson).filter((x) => typeof x === "string"),
  };
}

async function requireThread(store: LocalStore, id: string): Promise<Thread> {
  const t = await repos(store).threads.get(id);
  if (!t) throw new AgentError("not_found", `Thread ${id} not found`);
  return t;
}

async function threadMessages(store: LocalStore, threadId: string): Promise<MessageRow[]> {
  const rows = await repos(store).messages.list(eq(schema.agentMessage.threadId, threadId));
  return rows.sort(
    (a, b) => a.seq - b.seq || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  );
}

/** Наступна позиція в розмові: не менше часу, але строго після останнього повідомлення. */
const nextSeq = (rows: readonly MessageRow[], now: number) =>
  Math.max(now, (rows.at(-1)?.seq ?? 0) + 1);

const isErrorReply = (m: MessageRow | Message) =>
  m.role === "assistant" &&
  ("trace" in m ? m.trace : parseArray<TraceEntry>(m.traceJson)).some((t) => t.kind === "error");

const titleFrom = (text: string) => {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line || "Нова розмова";
};

/**
 * Історія для моделі: останні повідомлення без відповідей-помилок; події (`tool`) — як
 * позначені рядки користувача; сусідні рядки однієї ролі зливаються; починається з користувача.
 */
export function historyTurns(rows: readonly MessageRow[], limits: AgentLimits): ChatTurn[] {
  const picked: ChatTurn[] = [];
  let chars = 0;
  for (const m of [...rows].reverse()) {
    if (picked.length >= limits.maxHistoryMessages) break;
    if (isErrorReply(m)) continue;
    const text =
      m.role === "tool"
        ? `<event>${cleanText(m.text, 2000)}</event>`
        : m.role === "user"
          ? cleanText(m.text, limits.maxInputChars)
          : cleanText(m.text, limits.maxInputChars);
    if (!text) continue;
    chars += text.length;
    if (chars > limits.maxHistoryChars && picked.length > 0) break;
    picked.unshift(m.role === "assistant" ? { role: "assistant", text } : { role: "user", text });
  }
  const merged: ChatTurn[] = [];
  for (const t of picked) {
    const last = merged.at(-1);
    if (last && last.role === t.role && last.role !== "tool" && t.role !== "tool") {
      last.text = `${last.text}\n\n${t.text}`;
    } else merged.push({ ...t } as ChatTurn);
  }
  while (merged[0] && merged[0].role !== "user") merged.shift();
  return merged;
}

// ── Розмови ──────────────────────────────────────────────────────────────

export const threadList = defineCommand({
  id: "agent.thread.list",
  summary: "List agent conversations, most recently updated first",
  mutates: false,
  input: z.object({ limit: z.number().int().min(1).max(500).default(50) }),
  run: async (i, ctx: AgentCtx): Promise<Thread[]> => {
    const rows = await repos(ctx.store).threads.list();
    return rows
      .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))
      .slice(0, i.limit);
  },
});

export const threadGet = defineCommand({
  id: "agent.thread.get",
  summary: "Read a conversation with its messages, tool activity and proposals",
  mutates: false,
  input: z.object({ id: z.string().min(1) }),
  run: async (i, ctx: AgentCtx) => {
    const thread = await requireThread(ctx.store, i.id);
    const messages = (await threadMessages(ctx.store, i.id)).map(toMessage);
    const ids = new Set(messages.flatMap((m) => m.proposalIds));
    const proposals = (await new DbProposalStore(ctx.store).views()).filter(
      (p) => ids.has(p.id) || p.threadId === i.id,
    );
    return { thread, messages, proposals };
  },
});

export const threadCreate = defineCommand({
  id: "agent.thread.create",
  summary: "Start an empty agent conversation",
  mutates: true,
  input: z.object({ title: z.string().trim().min(1).max(200).optional() }),
  run: async (i, ctx: AgentCtx): Promise<Thread> =>
    repos(ctx.store).threads.insert({
      title: i.title ?? (langOf(ctx) === "uk" ? "Нова розмова" : "New chat"),
    }),
});

export const threadRename = defineCommand({
  id: "agent.thread.rename",
  summary: "Rename an agent conversation",
  mutates: true,
  input: z.object({ id: z.string().min(1), title: z.string().trim().min(1).max(200) }),
  run: async (i, ctx: AgentCtx): Promise<Thread> => {
    await requireThread(ctx.store, i.id);
    return (await repos(ctx.store).threads.update(i.id, { title: i.title })) as Thread;
  },
});

export const threadDelete = defineCommand({
  id: "agent.thread.delete",
  summary: "Delete an agent conversation and its messages (pending proposals stay in the inbox)",
  mutates: true,
  input: z.object({ id: z.string().min(1) }),
  run: async (i, ctx: AgentCtx) => {
    await requireThread(ctx.store, i.id);
    const r = repos(ctx.store);
    const messages = await threadMessages(ctx.store, i.id);
    for (const m of messages) await r.messages.remove(m.id);
    await r.threads.remove(i.id);
    return { deleted: i.id, messages: messages.length };
  },
});

// ── Розмова з агентом ────────────────────────────────────────────────────

export interface SendResult {
  thread: Thread;
  /** Повідомлення користувача (при `retry` — те, на яке відповідали). */
  user: Message;
  reply: Message;
  proposals: ProposalView[];
}

export const send = defineCommand({
  id: "agent.send",
  summary:
    "Send a message to the agent: it reads data with tools and turns changes into proposals for the user",
  mutates: true,
  input: z.object({
    threadId: z.string().min(1).optional().describe("omit to start a new conversation"),
    text: z.string().trim().max(20_000).default("").describe("the user's message"),
    context: z.array(chipSchema).max(10).default([]).describe("context chips above the input"),
    retry: z
      .boolean()
      .default(false)
      .describe("answer the last user message again (after a quota or network error)"),
  }),
  run: async (i, ctx: AgentCtx): Promise<SendResult> => {
    const language = langOf(ctx);
    const limits = limitsOf(ctx);
    const timeZone = ctx.timeZone ?? deviceTimeZone();
    const r = repos(ctx.store);
    const proposals = new DbProposalStore(ctx.store);

    if (!i.retry && !i.text) throw new AgentError("invalid", "Empty message");
    let thread: Thread;
    if (i.threadId) thread = await requireThread(ctx.store, i.threadId);
    else {
      if (i.retry) throw new AgentError("invalid", "retry needs threadId");
      thread = await r.threads.insert({ title: titleFrom(i.text) });
    }

    let rows = await threadMessages(ctx.store, thread.id);
    let user: MessageRow;
    if (i.retry) {
      // Прибрати відповідь-помилку й відповісти на останнє повідомлення користувача ще раз.
      while (rows.at(-1) && isErrorReply(rows.at(-1) as MessageRow)) {
        await r.messages.remove((rows.at(-1) as MessageRow).id);
        rows = rows.slice(0, -1);
      }
      const last = rows.at(-1);
      if (last?.role !== "user") throw new AgentError("conflict", "Nothing to retry");
      user = last;
    } else {
      user = await r.messages.insert({
        threadId: thread.id,
        role: "user",
        text: i.text,
        seq: nextSeq(rows, ctx.now().getTime()),
      });
      rows = [...rows, user];
    }

    const chips: ContextChip[] = i.context;
    const system = systemPrompt({
      now: ctx.now(),
      timeZone,
      language,
      chips,
      toolNames: exposedCommands(ctx.tools, ctx.policy).map((c) => c.id),
    });
    const created: string[] = [];
    // Модель: розмова → глобальна → запасна (W8a). Без `models` — завжди `ctx.llm`.
    const settings = ctx.models ? await readModelSettings(ctx.store) : null;
    const info = settings ? resolveModel(settings, thread.model, "chat") : null;
    const llm = ctx.models && info ? ctx.models.llm(info) : ctx.llm;
    const providerName = info?.provider === "groq" ? "Groq" : "Gemini";
    let reply: MessageRow;
    try {
      const result = await runAgentTurn({
        llm,
        registry: ctx.tools,
        toolCtx: ctx.toolCtx,
        system,
        turns: historyTurns(rows, limits),
        limits,
        language,
        ...(ctx.policy ? { policy: ctx.policy } : {}),
        onProposal: async (id) => {
          created.push(id);
          // Пропозиція з іншим сховищем у реєстрі — не наша таблиця, прив'язувати нічого.
          if (await proposals.view(id)) await proposals.attachThread(id, thread.id);
        },
      });
      reply = await r.messages.insert({
        threadId: thread.id,
        role: "assistant",
        text: result.text,
        seq: nextSeq(rows, ctx.now().getTime()),
        traceJson: JSON.stringify(result.trace),
        proposalIdsJson: JSON.stringify(result.proposalIds),
        model: llm.model,
      });
    } catch (e) {
      const err = toAgentError(e, language, timeZone, ctx.debug, providerName);
      const alt =
        err.code === "quota" && ctx.models && settings && info
          ? switchCandidate(
              catalogOf(settings.cache, settings.experimental),
              info,
              ctx.models,
              ctx.now(),
            )
          : null;
      // Відповідь-помилка видна в історії; `retry` її прибере. Пропозиції, створені до помилки, — з нею.
      await r.messages.insert({
        threadId: thread.id,
        role: "assistant",
        text: "",
        seq: nextSeq(rows, ctx.now().getTime()),
        traceJson: JSON.stringify([
          {
            kind: "error",
            code: err.code,
            label: err.message,
            ...(err.retryAt ? { retryAt: err.retryAt.toISOString() } : {}),
            ...(info ? { model: info.ref } : {}),
            ...(alt ? { switchTo: { ref: alt.ref, label: alt.label } } : {}),
          } satisfies TraceEntry,
        ]),
        proposalIdsJson: JSON.stringify(created),
        model: llm.model,
      });
      await r.threads.update(thread.id, { title: thread.title });
      throw new AgentError(err.code, err.message, {
        ...err.opts,
        threadId: thread.id,
        cause: err.opts.cause ?? e,
      });
    }
    // Підняти розмову в списку (updated_at).
    const updated = (await r.threads.update(thread.id, { title: thread.title })) as Thread;
    const props: ProposalView[] = [];
    for (const id of created) {
      const view = await proposals.view(id);
      if (view) props.push(view);
    }
    return { thread: updated, user: toMessage(user), reply: toMessage(reply), proposals: props };
  },
});

// ── Пропозиції ───────────────────────────────────────────────────────────

const STATUS_FILTER = ["pending", "applied", "rejected", "all"] as const;

export const proposalList = defineCommand({
  id: "agent.proposal.list",
  summary: "List agent proposals (pending by default), oldest first",
  mutates: false,
  input: z.object({
    status: z.enum(STATUS_FILTER).default("pending"),
    threadId: z.string().optional(),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  run: async (i, ctx: AgentCtx): Promise<ProposalView[]> => {
    const views = await new DbProposalStore(ctx.store).views();
    const filtered = views.filter(
      (p) =>
        (i.status === "all" || p.status === i.status) && (!i.threadId || p.threadId === i.threadId),
    );
    // Вирішені — найновіші першими (блок «Нещодавно вирішено»).
    if (i.status !== "pending") filtered.reverse();
    return filtered.slice(0, i.limit);
  },
});

async function recordDecision(ctx: AgentCtx, p: ProposalView, text: string): Promise<void> {
  if (!p.threadId) return;
  const thread = await repos(ctx.store).threads.get(p.threadId);
  if (!thread) return;
  const rows = await threadMessages(ctx.store, thread.id);
  await repos(ctx.store).messages.insert({
    threadId: thread.id,
    role: "tool",
    text,
    seq: nextSeq(rows, ctx.now().getTime()),
    proposalIdsJson: JSON.stringify([p.id]),
  });
}

type Decision = "applied" | "rejected" | "policy";

const decisionText = (lang: AgentLanguage, p: ProposalView, d: Decision) => {
  const subject = subjectOf(p.input);
  const what = cleanText(`${p.command}${subject ? ` «${subject}»` : ""}`, 300);
  const uk = {
    applied: "Користувач підтвердив",
    rejected: "Користувач відхилив",
    policy: "Відхилено політикою агента",
  };
  const en = {
    applied: "The user applied",
    rejected: "The user rejected",
    policy: "Rejected by the agent policy",
  };
  return `${(lang === "uk" ? uk : en)[d]}: ${what}`;
};

async function pendingView(ctx: AgentCtx, id: string): Promise<ProposalView> {
  const view = await new DbProposalStore(ctx.store).view(id);
  if (!view) throw new AgentError("not_found", `Proposal ${id} not found`);
  if (!isPending(view))
    throw new AgentError("conflict", `Proposal ${id} is already ${view.status}`);
  return view;
}

/** Помилка модуля з кодом (`WorkspaceError`, `NotesError`) — текст наш, його можна показати. */
const isTypedModuleError = (e: unknown): e is Error & { code: string } =>
  e instanceof Error && typeof (e as { code?: unknown }).code === "string";

/** Подвійний клік у межах одного сховища — одне застосування й одна подія в розмові. */
const applying = new WeakMap<LocalStore, Map<string, Promise<unknown>>>();

async function applyOnce(ctx: AgentCtx, id: string) {
  const p = await pendingView(ctx, id);
  const store = new DbProposalStore(ctx.store);
  // Рядок синкається з інших пристроїв і з Sheets: виконуємо лише змінну команду, яку агент
  // має право пропонувати за політикою цього хоста. Інакше — відхилити з приміткою `policy`.
  const allowed = exposedCommands(ctx.tools, ctx.policy).find((c) => c.id === p.command);
  if (!allowed?.mutates) {
    await store.decide(id, {
      status: "rejected",
      decidedAt: ctx.now().toISOString(),
      note: "policy",
    });
    await recordDecision(ctx, p, decisionText(langOf(ctx), p, "policy"));
    throw new AgentError(
      "policy",
      langOf(ctx) === "uk"
        ? `Команда ${cleanText(p.command, 100)} недоступна агенту — пропозицію відхилено.`
        : `Command ${cleanText(p.command, 100)} is not available to the agent; the proposal was rejected.`,
    );
  }
  let result: unknown;
  try {
    result = await ctx.tools.apply(id, ctx.toolCtx);
  } catch (e) {
    // Команду вже не можна виконати (запис змінено) — пропозиція лишається «очікує».
    if (e instanceof AgentError) throw e;
    if (isTypedModuleError(e) && !(e instanceof CommandError)) {
      throw new AgentError("conflict", cleanText(e.message, 500), { cause: e });
    }
    throw toAgentError(e, langOf(ctx), ctx.timeZone, ctx.debug);
  }
  await recordDecision(ctx, p, decisionText(langOf(ctx), p, "applied"));
  return { proposal: (await store.view(id)) ?? p, result };
}

export const proposalApply = defineCommand({
  id: "agent.proposal.apply",
  summary:
    "Apply a pending agent proposal: run its command on behalf of the agent and record the result",
  mutates: true,
  input: z.object({ id: z.string().min(1) }),
  run: async (i, ctx: AgentCtx): Promise<{ proposal: ProposalView; result: unknown }> => {
    let map = applying.get(ctx.store);
    if (!map) {
      map = new Map();
      applying.set(ctx.store, map);
    }
    const running = map.get(i.id);
    if (running) return running as Promise<{ proposal: ProposalView; result: unknown }>;
    const task = applyOnce(ctx, i.id).finally(() => map.delete(i.id));
    map.set(i.id, task);
    return task;
  },
});

export const proposalReject = defineCommand({
  id: "agent.proposal.reject",
  summary: "Reject a pending agent proposal; nothing changes",
  mutates: true,
  input: z.object({ id: z.string().min(1) }),
  run: async (i, ctx: AgentCtx): Promise<{ proposal: ProposalView }> => {
    const p = await pendingView(ctx, i.id);
    try {
      await ctx.tools.reject(i.id);
    } catch (e) {
      throw toAgentError(e, langOf(ctx), ctx.timeZone, ctx.debug);
    }
    await recordDecision(ctx, p, decisionText(langOf(ctx), p, "rejected"));
    return { proposal: (await new DbProposalStore(ctx.store).view(i.id)) ?? p };
  },
});

export const agentCommands: AnyCommand<AgentCtx>[] = [
  threadList,
  threadGet,
  threadCreate,
  threadRename,
  threadDelete,
  send,
  proposalList,
  proposalApply,
  proposalReject,
  ...modelCommands,
];

/**
 * Реєстр модулів для агента з пропозиціями в `agent_proposal`. Хост: `agentToolRegistry(
 * [...workspaceCommands, ...notesCommands], store)` → `AgentCtx.tools`.
 */
export function agentToolRegistry<C>(
  commands: Iterable<AnyCommand<C>>,
  store: LocalStore,
  clock?: () => Date,
) {
  return new Registry<C>(commands, new DbProposalStore(store), clock);
}

/** Тільки видимі (не видалені) повідомлення розмови — для UI без `agent.thread.get`. */
export async function listMessages(store: LocalStore, threadId: string): Promise<Message[]> {
  return (await threadMessages(store, threadId)).map(toMessage);
}
