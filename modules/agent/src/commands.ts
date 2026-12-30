import {
  type AnyCommand,
  CommandError,
  defineCommand,
  isPending,
  Registry,
  uuidv5,
} from "@study/commands";
import { uuidv7 } from "@study/core";
import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import type { ChatLlm, ChatTurn } from "@study/providers";
import { eq, like } from "drizzle-orm";
import { z } from "zod";
import type { ConnectorCtx } from "./connectors";
import { AgentError, toAgentError } from "./errors";
import { MAX_SWITCHES, withRetry } from "./fallback";
import { AGENT_FILES, logFile } from "./files";
import { subjectOf } from "./labels";
import { ASK_TOOL_ID, type DelegateHandler, exposedCommands, runAgentTurn } from "./loop";
import {
  catalogOf,
  modelCommands,
  readModelSettings,
  resolveModel,
  switchCandidate,
} from "./models";
import { deviceTimeZone, localNow, systemPrompt } from "./prompt";
import { DbProposalStore, type ProposalView } from "./proposals";
import {
  type AskInput,
  answerForModel,
  answerMessageId,
  answerText,
  askSchema,
  endOfLocalDay,
  parseAnswer,
  QUESTION_NAMESPACE,
  type QuestionAnswer,
  type QuestionOption,
  type QuestionView,
  questionForModel,
  questionProposalIds,
  questionView,
  questionViews,
  validateAsk,
} from "./questions";
import { routineCommands } from "./routines";
import { cleanText, truncate } from "./safety";
import { suggestionCommands } from "./suggestions";
import {
  type AgentCtx,
  type AgentLanguage,
  type AgentLimits,
  type ContextChip,
  chipSchema,
  DEFAULT_LIMITS,
  DEFAULT_POLICY,
  type EveningTrace,
  type ToolPolicy,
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
  questions: createRepository(store, schema.agentQuestion),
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
function switchedLabel(language: AgentLanguage, failed: string[], now: string): string {
  const list = failed.join(", ");
  return language === "uk"
    ? `${list} не відповіла — відповідає ${now}`
    : `${list} did not respond — ${now} answered`;
}

export function historyTurns(
  rows: readonly MessageRow[],
  limits: AgentLimits,
  questions: readonly QuestionView[] = [],
): ChatTurn[] {
  const byMessage = new Map(questions.filter((q) => q.messageId).map((q) => [q.messageId, q]));
  const picked: ChatTurn[] = [];
  let chars = 0;
  const evening = (m: MessageRow) =>
    m.role === "assistant"
      ? parseArray<TraceEntry>(m.traceJson).find((x) => x.kind === "evening")
      : undefined;
  for (const m of [...rows].reverse()) {
    if (picked.length >= limits.maxHistoryMessages) break;
    if (isErrorReply(m)) continue;
    const asked = m.role === "assistant" ? byMessage.get(m.id) : undefined;
    const answer = m.role === "user" && m.answerOf ? parseAnswer(m.answerJson) : null;
    const plan = evening(m);
    const text = [
      m.role === "tool"
        ? `<event>${cleanText(m.text, 2000)}</event>`
        : cleanText(m.text, limits.maxInputChars),
      asked ? questionForModel(asked) : "",
      answer && m.answerOf ? answerForModel(m.answerOf, answer) : "",
      plan?.kind === "evening" && plan.context ? cleanText(plan.context, 4000) : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (!text) continue;
    chars += text.length;
    if (chars > limits.maxHistoryChars && picked.length > 0) break;
    picked.unshift(m.role === "assistant" ? { role: "assistant", text } : { role: "user", text });
    // Цю розмову почав застосунок: без ходу користувача перед ним повідомлення відкинулось би.
    if (plan) picked.unshift({ role: "user", text: "<event>evening planning opened</event>" });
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
    const questions = await questionViews(ctx.store, ctx.now(), i.id);
    return { thread, messages, proposals, questions };
  },
});

export const threadCreate = defineCommand({
  id: "agent.thread.create",
  summary: "Start an empty agent conversation",
  mutates: true,
  input: z.object({
    title: z.string().trim().min(1).max(200).optional(),
    agentId: z.string().min(1).optional().describe("team agent; omit for the main one"),
  }),
  run: async (i, ctx: AgentCtx): Promise<Thread> =>
    repos(ctx.store).threads.insert({
      agentId: i.agentId ?? null,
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
    // Питання розмови зникають разом з нею; їхні невирішені дії — відхилено.
    for (const q of await questionViews(ctx.store, ctx.now(), i.id)) {
      if (q.status === "open") await closeOptionProposals(ctx, q, new Set());
      await r.questions.remove(q.id);
    }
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
  /** Питання, яким модель завершила відповідь (`agent.ask`). */
  question: QuestionView | null;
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
      // Нове повідомлення користувача закриває відкрите питання розмови (рішення 21).
      await supersedeOpen(ctx, thread.id);
      user = await r.messages.insert({
        threadId: thread.id,
        role: "user",
        text: i.text,
        seq: nextSeq(rows, ctx.now().getTime()),
      });
      rows = [...rows, user];
    }

    const chips: ContextChip[] = i.context;
    // Файли агента — не обов'язкові: тека нотаток може бути недоступна.
    const file = async (name: string) => (await ctx.files?.read(name).catch(() => null)) ?? "";
    const profile = thread.agentId
      ? await createRepository(ctx.store, schema.agentProfile).get(thread.agentId)
      : null;
    const connected =
      (await (ctx.toolCtx as ConnectorCtx | undefined)?.connectors?.list().catch(() => []))
        ?.length ?? 0;
    const base = ctx.policy ?? DEFAULT_POLICY;
    // Без конекторів їхні інструменти лише засмічують запит; агенти команди не керують командою.
    const policyFor = (member: boolean): ToolPolicy => ({
      allow: base.allow,
      deny: [...base.deny, ...(connected ? [] : ["connectors."]), ...(member ? ["ws.agent."] : [])],
    });
    const policy = policyFor(!!profile);
    const team = await createRepository(ctx.store, schema.agentProfile).list();
    const shared = {
      user: await file(AGENT_FILES.user),
      memory: await file(AGENT_FILES.memory),
    };
    const system = systemPrompt({
      ...(profile ? { persona: profile } : { team }),
      ...shared,
      soul: await file(AGENT_FILES.soul),
      now: ctx.now(),
      timeZone,
      language,
      chips,
      toolNames: exposedCommands(ctx.tools, policy).map((c) => c.id),
    });
    const created: string[] = [];
    // Модель: розмова → глобальна → запасна (W8a). Без `models` — завжди `ctx.llm`.
    const settings = ctx.models ? await readModelSettings(ctx.store) : null;
    let info = settings ? resolveModel(settings, thread.model, "chat") : null;
    let reply: MessageRow;
    // Id відповіді наперед: питання (`agent.ask`) посилається на повідомлення, під яким стоїть.
    const replyId = uuidv7(ctx.now().getTime());
    let questionId: string | undefined;
    /** Моделі, що вже не відповіли на це повідомлення. */
    const tried = new Set<string>();
    const failed: string[] = [];
    let asked = false;
    const logSwitch = async (from: string, to: string, why: string) => {
      const date = new Intl.DateTimeFormat("en-CA", { timeZone }).format(ctx.now());
      await ctx.files
        ?.append(
          logFile(date),
          `- ${localNow(ctx.now(), timeZone, language)} — ${from} → ${to} (${why})`,
          date,
        )
        .catch(() => {});
    };
    const onProposal = async (id: string) => {
      created.push(id);
      // Пропозиція з іншим сховищем у реєстрі — не наша таблиця, прив'язувати нічого.
      if (await proposals.view(id)) await proposals.attachThread(id, thread.id);
    };
    /** Окремий хід агента команди: свій soul.md, спільна пам'ять, без питань і передоручень. */
    const delegateTo =
      (llm: ChatLlm): DelegateHandler =>
      async (args) => {
        const ref = String(args.agent ?? "");
        const member = team.find((a) => a.id === ref || a.name === ref);
        const task = cleanText(String(args.task ?? ""), 4000);
        if (!member || !task) throw new AgentError("invalid", "Unknown agent or empty task");
        const memberPolicy = policyFor(true);
        const result = await runAgentTurn({
          llm,
          registry: ctx.tools,
          toolCtx: ctx.toolCtx,
          system: systemPrompt({
            persona: member,
            ...shared,
            now: ctx.now(),
            timeZone,
            language,
            chips,
            toolNames: exposedCommands(ctx.tools, memberPolicy).map((c) => c.id),
          }),
          turns: [{ role: "user", text: task }],
          limits,
          language,
          policy: memberPolicy,
          onProposal,
        });
        return { name: member.name, text: result.text, proposalIds: result.proposalIds };
      };
    for (;;) {
      const llm = withRetry(ctx.models && info ? ctx.models.llm(info) : ctx.llm, ctx.sleep);
      try {
        const result = await runAgentTurn({
          llm,
          registry: ctx.tools,
          toolCtx: ctx.toolCtx,
          system,
          turns: historyTurns(rows, limits, await questionViews(ctx.store, ctx.now(), thread.id)),
          limits,
          language,
          policy,
          onProposal,
          ...(!profile && team.length > 0 ? { delegate: delegateTo(llm) } : {}),
          ask: async (args, reason) => {
            const q = await createQuestion(ctx, {
              threadId: thread.id,
              messageId: replyId,
              origin: "agent",
              raw: args,
              ...(reason ? { reason } : {}),
            });
            asked = true;
            return q.id;
          },
        });
        questionId = result.questionId;
        const trace = failed.length
          ? [
              ...result.trace,
              { kind: "limit", label: switchedLabel(language, failed, info?.label ?? llm.model) },
            ]
          : result.trace;
        reply = await r.messages.insert({
          id: replyId,
          threadId: thread.id,
          role: "assistant",
          text: result.text,
          seq: nextSeq(rows, ctx.now().getTime()),
          traceJson: JSON.stringify(trace),
          proposalIdsJson: JSON.stringify(result.proposalIds),
          model: llm.model,
        });
        break;
      } catch (e) {
        const providerName = info?.provider === "groq" ? "Groq" : "Gemini";
        const err = toAgentError(e, language, timeZone, ctx.debug, providerName);
        const alt =
          (err.code === "quota" || err.code === "network") && ctx.models && settings && info
            ? switchCandidate(
                catalogOf(settings.cache, settings.experimental),
                info,
                ctx.models,
                ctx.now(),
                tried.add(info.ref),
              )
            : null;
        // Модель не відповіла навіть після повторів — та сама відповідь іншою моделлю. Коли вже є
        // пропозиції чи питання, заново не починаємо: вийшли б дублікати.
        if (alt && info && created.length === 0 && !asked && tried.size <= MAX_SWITCHES) {
          failed.push(info.label);
          await logSwitch(info.label, alt.label, err.code);
          info = alt;
          continue;
        }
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
    }
    // Підняти розмову в списку (updated_at).
    const updated = (await r.threads.update(thread.id, { title: thread.title })) as Thread;
    const props: ProposalView[] = [];
    for (const id of created) {
      const view = await proposals.view(id);
      if (view) props.push(view);
    }
    const question = questionId ? await questionView(ctx.store, questionId, ctx.now()) : null;
    return {
      thread: updated,
      user: toMessage(user),
      reply: toMessage(reply),
      proposals: props,
      question,
    };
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
    includeQuestions: z
      .boolean()
      .default(false)
      .describe("also list proposals behind question options (decided by agent.answer)"),
  }),
  run: async (i, ctx: AgentCtx): Promise<ProposalView[]> => {
    const views = await new DbProposalStore(ctx.store).views();
    const hidden = i.includeQuestions ? new Set<string>() : await questionProposalIds(ctx.store);
    const filtered = views.filter(
      (p) =>
        !hidden.has(p.id) &&
        (i.status === "all" || p.status === i.status) &&
        (!i.threadId || p.threadId === i.threadId),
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

async function applyOnce(ctx: AgentCtx, id: string, record = true) {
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
    if (record) await recordDecision(ctx, p, decisionText(langOf(ctx), p, "policy"));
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
  // Відповідь зовнішньої програми потрібна і власнику, і моделі в наступному ході.
  const answer =
    p.command === "connectors.call" ? (result as { result?: string } | null)?.result : undefined;
  if (record) {
    const done = decisionText(langOf(ctx), p, "applied");
    await recordDecision(
      ctx,
      p,
      answer ? `${done}\n${truncate(cleanText(answer, 4000), 1500)}` : done,
    );
  }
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

// ── Питання агента (agent.ask, W8b) ─────────────────────────────────────

const QUESTION_STATUS_FILTER = ["open", "answered", "expired", "superseded", "all"] as const;

/** Відхилити невирішені пропозиції варіантів, крім `keep` (вибрані). Тихо: без подій у розмові. */
async function closeOptionProposals(
  ctx: AgentCtx,
  q: QuestionView,
  keep: ReadonlySet<string>,
): Promise<void> {
  const store = new DbProposalStore(ctx.store);
  for (const o of q.options) {
    if (!o.proposalId || keep.has(o.id)) continue;
    const view = await store.view(o.proposalId);
    if (view) {
      if (isPending(view)) {
        await store.decide(o.proposalId, {
          status: "rejected",
          decidedAt: ctx.now().toISOString(),
          note: "question",
        });
      }
      continue;
    }
    // Пропозиція в іншому сховищі реєстру хоста.
    const p = await ctx.tools.proposals.get(o.proposalId);
    if (p && isPending(p)) await ctx.tools.reject(o.proposalId);
  }
}

/** Відкрите питання розмови стає `superseded` (нове повідомлення користувача або нове питання). */
async function supersedeOpen(ctx: AgentCtx, threadId: string): Promise<void> {
  for (const q of await questionViews(ctx.store, ctx.now(), threadId)) {
    if (q.status !== "open") continue;
    await repos(ctx.store).questions.update(q.id, { status: "superseded" });
    await closeOptionProposals(ctx, q, new Set());
  }
}

const prettyIssues = (e: z.ZodError) =>
  e.issues
    .slice(0, 5)
    .map((x) => `${x.path.join(".") || "input"}: ${x.message}`)
    .join("; ");

/**
 * Зберегти питання: перевірити вхід, для варіантів з `action` створити пропозиції (через реєстр
 * з `caller: "agent"` — та сама політика й валідація, що для звичайних змін), закрити попереднє
 * відкрите питання розмови. Помилка — `AgentError("invalid")` з текстом для моделі.
 */
async function createQuestion(
  ctx: AgentCtx,
  args: {
    threadId: string;
    messageId: string | null;
    origin: "agent" | "planner";
    raw: unknown;
    reason?: string;
    id?: string;
  },
): Promise<QuestionView> {
  const parsed = askSchema.safeParse(args.raw ?? {});
  if (!parsed.success) throw new AgentError("invalid", `agent.ask: ${prettyIssues(parsed.error)}`);
  const input: AskInput = parsed.data;
  const now = ctx.now();
  const problem = validateAsk(input, now);
  if (problem) throw new AgentError("invalid", `agent.ask: ${problem}`);

  const allowed = new Map(exposedCommands(ctx.tools, ctx.policy).map((c) => [c.id, c]));
  for (const o of input.options) {
    if (!o.action) continue;
    if (!allowed.get(o.action.command)?.mutates) {
      throw new AgentError(
        "invalid",
        `agent.ask: option ${o.id}: ${cleanText(o.action.command, 100)} is not a data-changing tool available to the agent`,
      );
    }
  }
  const proposals = new DbProposalStore(ctx.store);
  const options: QuestionOption[] = [];
  const created: string[] = [];
  try {
    for (const o of input.options) {
      const opt: QuestionOption = {
        id: o.id,
        label: o.label,
        ...(o.detail ? { detail: o.detail } : {}),
      };
      if (o.action) {
        opt.action = { command: o.action.command, input: o.action.input };
        const r = await ctx.tools.invoke(o.action.command, o.action.input, ctx.toolCtx, {
          caller: "agent",
          reason: cleanText(args.reason ?? input.question, 300),
        });
        if (r.status !== "proposed") throw new AgentError("invalid", "action did not propose");
        created.push(r.proposal.id);
        opt.proposalId = r.proposal.id;
        if (await proposals.view(r.proposal.id))
          await proposals.attachThread(r.proposal.id, args.threadId);
      }
      options.push(opt);
    }
  } catch (e) {
    for (const id of created) {
      if (await proposals.view(id)) {
        await proposals.decide(id, {
          status: "rejected",
          decidedAt: now.toISOString(),
          note: "question",
        });
      } else await ctx.tools.reject(id).catch(() => undefined);
    }
    if (e instanceof AgentError) throw e;
    throw new AgentError("invalid", `agent.ask: ${cleanText(errorMessage(e), 500)}`, { cause: e });
  }

  await supersedeOpen(ctx, args.threadId);
  const row = await repos(ctx.store).questions.insert({
    ...(args.id ? { id: args.id } : {}),
    threadId: args.threadId,
    messageId: args.messageId,
    question: input.question,
    optionsJson: JSON.stringify(options),
    multi: input.multi,
    allowOther: input.allowOther,
    expiresAt: input.expiresAt
      ? new Date(input.expiresAt).toISOString()
      : endOfLocalDay(now, ctx.timeZone ?? deviceTimeZone()),
    defaultId: input.defaultId ?? null,
    origin: args.origin,
  });
  return (await questionView(ctx.store, row.id, now)) as QuestionView;
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const questionList = defineCommand({
  id: "agent.question.list",
  summary: "List agent questions (open by default) with their options and answers",
  mutates: false,
  input: z.object({
    status: z.enum(QUESTION_STATUS_FILTER).default("open"),
    threadId: z.string().optional(),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  run: async (i, ctx: AgentCtx): Promise<QuestionView[]> => {
    const views = (await questionViews(ctx.store, ctx.now(), i.threadId)).filter(
      (q) => i.status === "all" || q.status === i.status,
    );
    // Відкриті — від найстаріших; закриті — найновіші першими.
    if (i.status !== "open") views.reverse();
    return views.slice(0, i.limit);
  },
});

export const questionCreate = defineCommand({
  id: "agent.question.create",
  summary:
    "Ask the user a question with options without the LLM (planner, host): options with an action apply it when chosen",
  mutates: true,
  input: askSchema.extend({
    id: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("stable id: the same id returns the existing question"),
    threadId: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("conversation; created with this id if missing"),
    threadTitle: z.string().trim().min(1).max(200).optional(),
    text: z.string().trim().max(2000).optional().describe("assistant message above the card"),
    origin: z.enum(["agent", "planner"]).default("planner"),
  }),
  run: async (i, ctx: AgentCtx): Promise<{ thread: Thread; question: QuestionView }> => {
    const r = repos(ctx.store);
    if (i.id) {
      const existing = await questionView(ctx.store, i.id, ctx.now());
      if (existing)
        return { thread: await requireThread(ctx.store, existing.threadId), question: existing };
    }
    const uk = langOf(ctx) === "uk";
    let thread = i.threadId ? await r.threads.get(i.threadId) : undefined;
    thread ??= await r.threads.insert({
      ...(i.threadId ? { id: i.threadId } : {}),
      title: i.threadTitle ?? (uk ? "План дня" : "Day plan"),
    });
    const { id, threadId: _t, threadTitle: _tt, text, origin, ...ask } = i;
    const rows = await threadMessages(ctx.store, thread.id);
    const messageId = uuidv7(ctx.now().getTime());
    const question = await createQuestion(ctx, {
      threadId: thread.id,
      messageId,
      origin,
      raw: ask,
      ...(id ? { id } : {}),
    });
    await r.messages.insert({
      id: messageId,
      threadId: thread.id,
      role: "assistant",
      text: text ?? "",
      seq: nextSeq(rows, ctx.now().getTime()),
      traceJson: JSON.stringify([
        {
          kind: "tool",
          command: ASK_TOOL_ID,
          status: "done",
          questionId: question.id,
          label: uk ? "Поставив питання" : "Asked a question",
        } satisfies TraceEntry,
      ]),
    });
    const updated = (await r.threads.update(thread.id, { title: thread.title })) as Thread;
    return { thread: updated, question };
  },
});

const EVENING_KEY = "agent:evening";
/** Id вечірнього повідомлення: одне на вечір на всіх пристроях. */
export const eveningMessageId = (date: string) =>
  uuidv5(`${EVENING_KEY}:${date}`, QUESTION_NAMESPACE);

const eveningOf = (m: MessageRow): EveningTrace | undefined =>
  parseArray<TraceEntry>(m.traceJson).find((x): x is EveningTrace => x.kind === "evening");

/** Жива розмова вечірніх планів: де стоїть останнє таке повідомлення. */
async function eveningThread(store: LocalStore): Promise<Thread | undefined> {
  const r = repos(store);
  const last = (await r.messages.list(like(schema.agentMessage.traceJson, '%"kind":"evening"%')))
    .filter(eveningOf)
    .sort((a, b) => b.seq - a.seq);
  for (const m of last) {
    const thread = await r.threads.get(m.threadId);
    if (thread) return thread;
  }
  return undefined;
}

export interface EveningPost {
  thread: Thread;
  message: Message;
  /** false — повідомлення за цей вечір уже було. */
  created: boolean;
}

export const eveningPost = defineCommand({
  id: "agent.evening.post",
  summary:
    "Start planning the next day without the LLM: one assistant message per evening (or a mark that the plan is made) in the conversation of evening plans",
  mutates: true,
  input: z.object({
    date: z.iso.date().describe("the ending day"),
    text: z.string().trim().min(1).max(2000),
    threadTitle: z.string().trim().min(1).max(200).optional(),
    context: z.string().max(8000).optional().describe("task lists for the model, not shown"),
    done: z.boolean().default(false).describe("the plan is made: an event line, not a message"),
  }),
  run: async (i, ctx: AgentCtx): Promise<EveningPost | null> => {
    const r = repos(ctx.store);
    const table = schema.agentMessage;
    const id = i.done ? undefined : await eveningMessageId(i.date);
    const posted = async (): Promise<EveningPost | null> => {
      const m = id ? await r.messages.get(id) : undefined;
      const thread = m && (await r.threads.get(m.threadId));
      return m && thread ? { thread, message: toMessage(m), created: false } : null;
    };
    if (id) {
      const row = await ctx.store.db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.id, id))
        .get();
      // Розмову цього вечора видалили — не починати її знову.
      if (row) return posted();
    }
    const uk = langOf(ctx) === "uk";
    let thread = await eveningThread(ctx.store);
    if (!thread) {
      const title = i.threadTitle ?? (uk ? "План на завтра" : "Plan for tomorrow");
      const threadId = await uuidv5(EVENING_KEY, QUESTION_NAMESPACE);
      try {
        // Один id на всіх пристроях, щоб після синку розмова була одна.
        thread = await r.threads.insert({ id: threadId, title });
      } catch {
        // Її видалили (id зайнятий) або щойно створив паралельний виклик.
        thread = (await r.threads.get(threadId)) ?? (await r.threads.insert({ title }));
      }
    }
    const rows = await threadMessages(ctx.store, thread.id);
    let message: MessageRow;
    try {
      message = await r.messages.insert({
        ...(id ? { id } : {}),
        threadId: thread.id,
        role: i.done ? "tool" : "assistant",
        text: i.text,
        seq: nextSeq(rows, ctx.now().getTime()),
        traceJson: JSON.stringify([
          {
            kind: "evening",
            date: i.date,
            label: thread.title,
            ...(i.context ? { context: i.context } : {}),
            ...(i.done ? { done: true } : {}),
          } satisfies TraceEntry,
        ]),
      });
    } catch (e) {
      const same = await posted();
      if (same) return same;
      throw e;
    }
    const updated = (await r.threads.update(thread.id, { title: thread.title })) as Thread;
    return { thread: updated, message: toMessage(message), created: true };
  },
});

export const questionExpire = defineCommand({
  id: "agent.question.expire",
  summary: "Close questions past their expiry time and reject their pending option proposals",
  mutates: true,
  input: z.object({ threadId: z.string().optional() }),
  run: async (i, ctx: AgentCtx): Promise<{ expired: string[] }> => {
    const r = repos(ctx.store);
    const expired: string[] = [];
    for (const q of await questionViews(ctx.store, ctx.now(), i.threadId)) {
      if (q.status !== "expired") continue;
      const row = await r.questions.get(q.id);
      if (row && row.status !== "expired" && row.status !== "answered") {
        await r.questions.update(q.id, { status: "expired" });
        expired.push(q.id);
      }
      await closeOptionProposals(ctx, q, new Set());
    }
    return { expired };
  },
});

export interface AnswerResult {
  question: QuestionView;
  /** Повідомлення користувача «Обрано: …» (`answer_of`). */
  message: Message;
  /** Застосовані дії вибраних варіантів. */
  applied: Array<{ optionId: string; proposalId: string; result: unknown }>;
  /** Дії, які не вдалося застосувати (пропозиція лишається «очікує» — її видно у «Пропозиціях»). */
  failed: Array<{ optionId: string; proposalId: string; code: string; message: string }>;
  /** Новий хід агента (лише `origin: agent` і `continue`). */
  reply: SendResult | null;
  /** Хід агента не вдався (офлайн, ліміт): відповідь збережена, «Продовжити» = `agent.send { retry }`. */
  error: { code: string; message: string; retryAt?: string } | null;
  /** Ця сама відповідь уже була дана (повторне натискання, інший пристрій). */
  already: boolean;
}

const sameAnswer = (a: QuestionAnswer | null, b: QuestionAnswer) =>
  !!a &&
  [...a.optionIds].sort().join("\u0000") === [...b.optionIds].sort().join("\u0000") &&
  (a.other ?? "") === (b.other ?? "");

const answering = new WeakMap<LocalStore, Map<string, Promise<AnswerResult>>>();

async function answerOnce(
  ctx: AgentCtx,
  i: {
    questionId: string;
    optionIds: string[];
    other?: string | undefined;
    via: "app" | "notification";
    continue: boolean;
  },
): Promise<AnswerResult> {
  const lang = langOf(ctx);
  const r = repos(ctx.store);
  const q = await questionView(ctx.store, i.questionId, ctx.now());
  if (!q) throw new AgentError("not_found", `Question ${i.questionId} not found`);
  const other = i.other?.trim() ? cleanText(i.other, 500) : undefined;
  const answer: QuestionAnswer = {
    optionIds: [...new Set(i.optionIds)],
    ...(other ? { other } : {}),
  };
  if (q.status === "answered") {
    if (!sameAnswer(q.answer, answer))
      throw new AgentError("conflict", `Question ${q.id} is already answered`);
    const msg = q.answerMessageId ? await r.messages.get(q.answerMessageId) : undefined;
    if (!msg) throw new AgentError("conflict", `Question ${q.id} is already answered`);
    return {
      question: q,
      message: toMessage(msg),
      applied: [],
      failed: [],
      reply: null,
      error: null,
      already: true,
    };
  }
  if (q.status !== "open") throw new AgentError("conflict", `Question ${q.id} is ${q.status}`);
  const known = new Set(q.options.map((o) => o.id));
  const unknown = answer.optionIds.filter((id) => !known.has(id));
  if (unknown.length > 0)
    throw new AgentError("invalid", `Unknown option ${cleanText(unknown.join(", "), 200)}`);
  if (!q.multi && answer.optionIds.length > 1)
    throw new AgentError("invalid", "This question takes one option");
  if (other && !q.allowOther)
    throw new AgentError("invalid", "This question has no free-text answer");
  if (answer.optionIds.length === 0 && !other) throw new AgentError("invalid", "Choose an option");
  if (i.via === "notification") answer.via = "notification";

  const thread = await requireThread(ctx.store, q.threadId);
  const chosen = q.options.filter((o) => answer.optionIds.includes(o.id));
  const rows = await threadMessages(ctx.store, thread.id);
  const answerJson = JSON.stringify(answer);
  const message = await r.messages.insert({
    id: await answerMessageId(q.id),
    threadId: thread.id,
    role: "user",
    text: answerText(lang, q, answer),
    seq: nextSeq(rows, ctx.now().getTime()),
    answerOf: q.id,
    answerJson,
    proposalIdsJson: JSON.stringify(chosen.flatMap((o) => (o.proposalId ? [o.proposalId] : []))),
  });
  await r.questions.update(q.id, {
    status: "answered",
    answerJson,
    answeredAt: ctx.now().toISOString(),
  });

  // Вибір = підтвердження: дії вибраних варіантів застосовуються, решта — відхиляються.
  const applied: AnswerResult["applied"] = [];
  const failed: AnswerResult["failed"] = [];
  const store = new DbProposalStore(ctx.store);
  for (const o of chosen) {
    if (!o.proposalId) continue;
    const view = await store.view(o.proposalId);
    if (view && view.status === "applied") {
      applied.push({ optionId: o.id, proposalId: o.proposalId, result: view.result });
      continue;
    }
    try {
      const done = await applyOnce(ctx, o.proposalId, false);
      applied.push({ optionId: o.id, proposalId: o.proposalId, result: done.result });
    } catch (e) {
      const err = e instanceof AgentError ? e : toAgentError(e, lang, ctx.timeZone, ctx.debug);
      failed.push({
        optionId: o.id,
        proposalId: o.proposalId,
        code: err.code,
        message: err.message,
      });
    }
  }
  await closeOptionProposals(ctx, q, new Set(chosen.map((o) => o.id)));
  await r.threads.update(thread.id, { title: thread.title });

  let reply: SendResult | null = null;
  let error: AnswerResult["error"] = null;
  if (q.origin === "agent" && i.continue) {
    try {
      reply = await send.run({ threadId: thread.id, text: "", context: [], retry: true }, ctx);
    } catch (e) {
      const err = e instanceof AgentError ? e : toAgentError(e, lang, ctx.timeZone, ctx.debug);
      error = {
        code: err.code,
        message: err.message,
        ...(err.retryAt ? { retryAt: err.retryAt.toISOString() } : {}),
      };
    }
  }
  return {
    question: (await questionView(ctx.store, q.id, ctx.now())) as QuestionView,
    message: toMessage(message),
    applied,
    failed,
    reply,
    error,
    already: false,
  };
}

export const answerQuestion = defineCommand({
  id: "agent.answer",
  summary:
    "Answer an agent question: record the choice, apply the chosen options' actions, reject the others and let the agent continue",
  mutates: true,
  input: z.object({
    questionId: z.string().min(1),
    optionIds: z.array(z.string().min(1).max(40)).max(6).default([]),
    other: z.string().max(2000).optional().describe("free text for 'Other…'"),
    via: z.enum(["app", "notification"]).default("app"),
    continue: z
      .boolean()
      .default(true)
      .describe("run the agent's next turn now (questions from the LLM); false — only record"),
  }),
  run: async (i, ctx: AgentCtx): Promise<AnswerResult> => {
    let map = answering.get(ctx.store);
    if (!map) {
      map = new Map();
      answering.set(ctx.store, map);
    }
    const running = map.get(i.questionId);
    if (running) return running;
    const task = answerOnce(ctx, i).finally(() => map.delete(i.questionId));
    map.set(i.questionId, task);
    return task;
  },
});

export const agentCommands: AnyCommand<AgentCtx>[] = [
  ...routineCommands,
  ...suggestionCommands,
  threadList,
  threadGet,
  threadCreate,
  threadRename,
  threadDelete,
  send,
  proposalList,
  proposalApply,
  proposalReject,
  questionList,
  questionCreate,
  eveningPost,
  questionExpire,
  answerQuestion,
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
