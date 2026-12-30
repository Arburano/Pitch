import { type AnyCommand, Registry } from "@study/commands";
import {
  applyRemote,
  collectOutbox,
  type LocalStore,
  openStore,
  type Row,
  type schema,
} from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { type NotesCtx, notesCommands } from "@study/notes-module";
import {
  type ChatReply,
  type ChatRequest,
  type ChatToolCall,
  NetworkError,
  ScriptedChatLlm,
} from "@study/providers";
import { MemoryFs } from "@study/vault";
import { type TaskView, type WorkspaceCtx, workspaceCommands } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import {
  type AgentCtx,
  type AnswerResult,
  agentCommands,
  agentToolRegistry,
  DbProposalStore,
  endOfLocalDay,
  type ProposalView,
  type QuestionView,
  type SendResult,
  type Thread,
  toQuestion,
} from "./index";

type ToolCtx = WorkspaceCtx & NotesCtx;

const call = (name: string, args: Record<string, unknown> = {}, id?: string): ChatToolCall => ({
  id: id ?? `call-${name}`,
  name,
  args,
});
const tools = (...calls: ChatToolCall[]): ChatReply => ({ text: "", toolCalls: calls });
const answer = (text: string): ChatReply => ({ text, toolCalls: [] });

/** Годинник, який тест може пересувати. */
const clock = { now: Date.parse("2026-12-14T10:00:00Z") }; // пн, 12:00 Київ

async function harness(
  steps: ConstructorParameters<typeof ScriptedChatLlm>[0] = [],
  opts: { store?: LocalStore; llm?: AgentCtx["llm"] } = {},
) {
  const store =
    opts.store ??
    (await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => clock.now }));
  const toolCtx: ToolCtx = {
    store,
    fs: new MemoryFs(),
    root: "/vault",
    now: () => new Date(clock.now),
    timeZone: "Europe/Kyiv",
  };
  const registry = agentToolRegistry<ToolCtx>(
    [...workspaceCommands, ...notesCommands] as AnyCommand<ToolCtx>[],
    store,
    () => new Date(clock.now),
  );
  const llm = new ScriptedChatLlm(steps);
  const ctx: AgentCtx<ToolCtx> = {
    store,
    now: () => new Date(clock.now),
    timeZone: "Europe/Kyiv",
    llm: opts.llm ?? llm,
    tools: registry,
    toolCtx,
  };
  const agent = new Registry<AgentCtx>(agentCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await agent.invoke(id, input, ctx as AgentCtx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const user = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, toolCtx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  return { store, ctx, llm, run, user, agent };
}

async function twoTasks(h: Awaited<ReturnType<typeof harness>>) {
  const a = await h.user<TaskView>("ws.task.add", { title: "Англійська", planDate: "2026-12-14" });
  const b = await h.user<TaskView>("ws.task.add", { title: "Звіт", planDate: "2026-12-14" });
  return { a, b };
}

const askArgs = (a: TaskView, b: TaskView) => ({
  question: "Не вміщається 2 задачі: що перенести на завтра?",
  options: [
    {
      id: "a",
      label: "Англійська",
      detail: "Урок → завтра",
      action: { command: "ws.day.move", input: { taskId: a.id, to: "tomorrow" } },
    },
    {
      id: "b",
      label: "Звіт",
      action: { command: "ws.day.move", input: { taskId: b.id, to: "tomorrow" } },
    },
    { id: "none", label: "Нічого" },
  ],
  defaultId: "a",
});

const lastRequest = (llm: ScriptedChatLlm): ChatRequest => llm.requests.at(-1) as ChatRequest;
const userTexts = (req: ChatRequest) =>
  req.turns.flatMap((t) => (t.role === "user" || t.role === "assistant" ? [t.text] : []));

describe("agent.ask — built-in tool", () => {
  it("ends the turn, stores the question and turns actions into hidden proposals", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    const llm = new ScriptedChatLlm([
      { text: "Є два варіанти.", toolCalls: [call("agent__ask", askArgs(a, b))] },
    ]);
    h.ctx.llm = llm;

    const r = await h.run<SendResult>("agent.send", { text: "План не влазить, що робити?" });
    // Питання завершує хід: модель не викликали вдруге.
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]?.tools.map((t) => t.name)).toContain("agent__ask");
    expect(llm.requests[0]?.system).toContain("agent.ask");
    expect(r.reply.text).toBe("Є два варіанти.");
    const q = r.question as QuestionView;
    expect(q).toMatchObject({
      threadId: r.thread.id,
      messageId: r.reply.id,
      status: "open",
      origin: "agent",
      multi: false,
      allowOther: false,
      defaultId: "a",
      // Кінець дня в Києві (UTC+2).
      expiresAt: "2026-12-14T21:59:59.999Z",
      answer: null,
    });
    expect(r.reply.trace).toEqual([
      {
        kind: "tool",
        command: "agent.ask",
        status: "done",
        questionId: q.id,
        label: "Поставив питання",
      },
    ]);
    expect(q.options.map((o) => [o.id, Boolean(o.proposalId)])).toEqual([
      ["a", true],
      ["b", true],
      ["none", false],
    ]);
    // Пропозиції варіантів не окремі картки: ні в повідомленні, ні в списку за замовчуванням.
    expect(r.reply.proposalIds).toEqual([]);
    expect(r.proposals).toEqual([]);
    expect(await h.run<ProposalView[]>("agent.proposal.list")).toEqual([]);
    const all = await h.run<ProposalView[]>("agent.proposal.list", { includeQuestions: true });
    expect(all.map((p) => [p.command, p.status, p.threadId])).toEqual([
      ["ws.day.move", "pending", r.thread.id],
      ["ws.day.move", "pending", r.thread.id],
    ]);
    // Нічого не змінено.
    expect((await h.user<TaskView>("ws.task.get", { id: a.id })).planDate).toBe("2026-12-14");

    const open = await h.run<QuestionView[]>("agent.question.list", { threadId: r.thread.id });
    expect(open.map((x) => x.id)).toEqual([q.id]);
    const got = await h.run<{ questions: QuestionView[] }>("agent.thread.get", { id: r.thread.id });
    expect(got.questions.map((x) => x.id)).toEqual([q.id]);
  });

  it("answer applies the chosen action, rejects the others and resumes after a restart", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    h.ctx.llm = new ScriptedChatLlm([tools(call("agent__ask", askArgs(a, b)))]);
    const sent = await h.run<SendResult>("agent.send", { text: "Що перенести?" });
    const q = sent.question as QuestionView;

    // «Перезапуск»: новий реєстр, нова модель, та сама база.
    clock.now += 60 * 60_000;
    const h2 = await harness([answer("Готово: Англійська завтра, Звіт сьогодні.")], {
      store: h.store,
    });
    const res = await h2.run<AnswerResult>("agent.answer", { questionId: q.id, optionIds: ["a"] });
    expect(res.already).toBe(false);
    expect(res.error).toBeNull();
    expect(res.question).toMatchObject({ status: "answered", answer: { optionIds: ["a"] } });
    expect(res.message).toMatchObject({
      role: "user",
      text: "Обрано: Англійська",
      answerOf: q.id,
    });
    expect(res.applied.map((x) => x.optionId)).toEqual(["a"]);
    expect(res.failed).toEqual([]);
    expect((await h2.user<TaskView>("ws.task.get", { id: a.id })).planDate).toBe("2026-12-15");
    expect((await h2.user<TaskView>("ws.task.get", { id: b.id })).planDate).toBe("2026-12-14");
    const props = await h2.run<ProposalView[]>("agent.proposal.list", {
      status: "all",
      includeQuestions: true,
    });
    expect(props.map((p) => p.status).sort()).toEqual(["applied", "rejected"]);

    // Новий хід: модель бачить питання й відповідь з id варіантів.
    expect(res.reply?.reply.text).toBe("Готово: Англійська завтра, Звіт сьогодні.");
    const texts = userTexts(lastRequest(h2.llm)).join("\n");
    expect(texts).toContain(`[asked the user, question ${q.id}`);
    expect(texts).toContain(`[answer to question ${q.id}: options a]`);
    expect(texts).toContain("Обрано: Англійська");

    // Повтор тієї самої відповіді (подвійне натискання, шторка) — без нових змін.
    const again = await h2.run<AnswerResult>("agent.answer", {
      questionId: q.id,
      optionIds: ["a"],
    });
    expect(again.already).toBe(true);
    expect(again.reply).toBeNull();
    await expect(
      h2.run("agent.answer", { questionId: q.id, optionIds: ["b"] }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("offline: the answer and actions are saved; the turn continues with retry", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    h.ctx.sleep = async () => {};
    const { a, b } = await twoTasks(h);
    let offline = true;
    h.ctx.llm = new ScriptedChatLlm([
      tools(call("agent__ask", askArgs(a, b))),
      // Перший запит і два повтори тієї ж моделі — без зв'язку.
      ...[1, 2, 3].map(() => () => {
        if (offline) throw new NetworkError("offline");
        return answer("unused");
      }),
      answer("Перенесено обидві."),
    ]);
    const q = (await h.run<SendResult>("agent.send", { text: "Що перенести?" }))
      .question as QuestionView;
    const res = await h.run<AnswerResult>("agent.answer", {
      questionId: q.id,
      optionIds: ["b"],
      via: "notification",
    });
    expect(res.error?.code).toBe("network");
    expect(res.question.answer).toEqual({ optionIds: ["b"], via: "notification" });
    expect((await h.user<TaskView>("ws.task.get", { id: b.id })).planDate).toBe("2026-12-15");
    offline = false;
    const cont = await h.run<SendResult>("agent.send", { threadId: q.threadId, retry: true });
    expect(cont.reply.text).toBe("Перенесено обидві.");
    expect(cont.user.answerOf).toBe(q.id);
  });

  it("validates questions and answers", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    const dup = {
      question: "?",
      options: [
        { id: "x", label: "1" },
        { id: "x", label: "2" },
      ],
    };
    const denied = {
      question: "Прийняти план?",
      options: [
        { id: "y", label: "Так", action: { command: "ws.day.accept", input: {} } },
        { id: "n", label: "Ні" },
      ],
    };
    const multi = { ...askArgs(a, b), multi: true, allowOther: true };
    const llm = new ScriptedChatLlm([
      tools(call("agent__ask", dup, "c1"), call("agent__ask", denied, "c2")),
      tools(call("agent__ask", multi, "c3"), call("agent__ask", multi, "c4")),
    ]);
    h.ctx.llm = llm;
    const r = await h.run<SendResult>("agent.send", { text: "?" });
    // Дві помилки повернуто моделі, вона спробувала ще раз; друге питання за відповідь — відмова.
    const second = llm.requests[1];
    const results = JSON.stringify(second?.turns.filter((t) => t.role === "tool"));
    expect(results).toContain("Option ids must be unique");
    expect(results).toContain("ws.day.accept is not a data-changing tool available to the agent");
    expect(r.reply.trace.map((t) => (t.kind === "tool" ? t.status : t.kind))).toEqual([
      "error",
      "error",
      "done",
    ]);
    const q = r.question as QuestionView;
    expect(q.multi).toBe(true);
    // Для невдалого питання пропозиції не лишились.
    const props = await h.run<ProposalView[]>("agent.proposal.list", { includeQuestions: true });
    expect(props).toHaveLength(2);

    await expect(
      h.run("agent.answer", { questionId: q.id, optionIds: ["zzz"] }),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(h.run("agent.answer", { questionId: q.id })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(
      h.run("agent.answer", { questionId: "nope", optionIds: ["a"] }),
    ).rejects.toMatchObject({ code: "not_found" });
    const res = await h.run<AnswerResult>("agent.answer", {
      questionId: q.id,
      optionIds: ["a", "b"],
      other: "і нагадай увечері",
      continue: false,
    });
    expect(res.message.text).toBe("Обрано: Англійська, Звіт\nІнше: і нагадай увечері");
    expect(res.applied).toHaveLength(2);
    expect(res.reply).toBeNull();
  });

  it("single-choice questions take one option; other needs allowOther", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    h.ctx.llm = new ScriptedChatLlm([tools(call("agent__ask", askArgs(a, b)))]);
    const q = (await h.run<SendResult>("agent.send", { text: "?" })).question as QuestionView;
    await expect(
      h.run("agent.answer", { questionId: q.id, optionIds: ["a", "b"] }),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      h.run("agent.answer", { questionId: q.id, optionIds: ["a"], other: "x" }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("a new user message supersedes the open question and rejects its actions", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    h.ctx.llm = new ScriptedChatLlm([tools(call("agent__ask", askArgs(a, b))), answer("Добре.")]);
    const sent = await h.run<SendResult>("agent.send", { text: "?" });
    const q = sent.question as QuestionView;
    await h.run<SendResult>("agent.send", { threadId: sent.thread.id, text: "Забудь, нічого" });
    const [closed] = await h.run<QuestionView[]>("agent.question.list", { status: "all" });
    expect(closed?.status).toBe("superseded");
    const props = await h.run<ProposalView[]>("agent.proposal.list", {
      status: "all",
      includeQuestions: true,
    });
    expect(props.map((p) => [p.status, p.decisionNote])).toEqual([
      ["rejected", "question"],
      ["rejected", "question"],
    ]);
    await expect(
      h.run("agent.answer", { questionId: q.id, optionIds: ["a"] }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("expires at expiresAt: no answer, expire closes rows and rejects actions", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const h = await harness();
    const { a, b } = await twoTasks(h);
    h.ctx.llm = new ScriptedChatLlm([
      tools(call("agent__ask", { ...askArgs(a, b), expiresAt: "2026-12-14T11:00:00Z" })),
    ]);
    const q = (await h.run<SendResult>("agent.send", { text: "?" })).question as QuestionView;
    expect(q.expiresAt).toBe("2026-12-14T11:00:00.000Z");
    clock.now = Date.parse("2026-12-14T11:00:00Z");
    expect(await h.run<QuestionView[]>("agent.question.list")).toEqual([]);
    await expect(
      h.run("agent.answer", { questionId: q.id, optionIds: ["a"] }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await h.run("agent.question.expire")).toEqual({ expired: [q.id] });
    expect(await h.run("agent.question.expire")).toEqual({ expired: [] });
    const props = await h.run<ProposalView[]>("agent.proposal.list", {
      status: "rejected",
      includeQuestions: true,
    });
    expect(props).toHaveLength(2);
    // Термін у минулому моделі не приймається.
    h.ctx.llm = new ScriptedChatLlm([
      tools(call("agent__ask", { ...askArgs(a, b), expiresAt: "2026-12-14T10:00:00Z" })),
      answer("Ок."),
    ]);
    const r = await h.run<SendResult>("agent.send", { text: "?" });
    expect(r.question).toBeNull();
    expect(r.reply.trace[0]).toMatchObject({ command: "agent.ask", status: "error" });
  });
});

describe("agent.question.create — planner questions without the LLM", () => {
  it("creates an idempotent question in a fixed thread; the answer applies fully offline", async () => {
    clock.now = Date.parse("2026-12-14T06:10:00Z");
    const llm = new ScriptedChatLlm([]);
    const h = await harness([], { llm });
    const { a, b } = await twoTasks(h);
    const input = {
      ...askArgs(a, b),
      id: "0193a8f2-0000-7000-8000-000000000001",
      threadId: "0193a8f2-0000-7000-8000-0000000000aa",
      threadTitle: "План дня",
      text: "План на понеділок · 5 задач",
    };
    const created = await h.run<{ thread: Thread; question: QuestionView }>(
      "agent.question.create",
      input,
    );
    expect(created.thread).toMatchObject({ id: input.threadId, title: "План дня" });
    expect(created.question).toMatchObject({ id: input.id, origin: "planner", status: "open" });
    const same = await h.run<{ question: QuestionView }>("agent.question.create", input);
    expect(same.question.id).toBe(input.id);
    expect(await h.run<QuestionView[]>("agent.question.list")).toHaveLength(1);

    const thread = await h.run<{
      messages: Array<{ id: string; role: string; text: string }>;
      questions: QuestionView[];
    }>("agent.thread.get", { id: input.threadId });
    expect(thread.messages.map((m) => [m.role, m.text])).toEqual([
      ["assistant", "План на понеділок · 5 задач"],
    ]);
    expect(thread.questions[0]?.messageId).toBe(thread.messages[0]?.id);

    const res = await h.run<AnswerResult>("agent.answer", {
      questionId: input.id,
      optionIds: ["b"],
      via: "notification",
    });
    expect(llm.requests).toHaveLength(0);
    expect(res.reply).toBeNull();
    expect(res.error).toBeNull();
    expect((await h.user<TaskView>("ws.task.get", { id: b.id })).planDate).toBe("2026-12-15");
    expect((await h.user<TaskView>("ws.task.get", { id: a.id })).planDate).toBe("2026-12-14");
  });

  it("rejects actions outside the agent policy", async () => {
    const h = await harness();
    await expect(
      h.run("agent.question.create", {
        question: "Видалити проєкт?",
        options: [
          { id: "y", label: "Так", action: { command: "ws.project.delete", input: { id: "p" } } },
          { id: "n", label: "Ні" },
        ],
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(await h.run<QuestionView[]>("agent.question.list", { status: "all" })).toEqual([]);
  });
});

/** Синк «через сервер»: усі локальні зміни `from` → `to`. */
async function sync(from: LocalStore, to: LocalStore) {
  const batch = await collectOutbox(from, 10_000);
  await applyRemote(to, batch.changes);
}

describe("agent_question merge", () => {
  it("an answer from one device survives a later supersede from another", async () => {
    clock.now = Date.parse("2026-12-14T10:00:00Z");
    const pa = await harness();
    const { a, b } = await twoTasks(pa);
    pa.ctx.llm = new ScriptedChatLlm([tools(call("agent__ask", askArgs(a, b)))]);
    const sent = await pa.run<SendResult>("agent.send", { text: "?" });
    const q = sent.question as QuestionView;
    const pb = await harness([answer("Ок.")]);
    await sync(pa.store, pb.store);

    await pa.run("agent.answer", { questionId: q.id, optionIds: ["a"], continue: false });
    clock.now += 60_000;
    // B ще не бачив відповіді й пише нове повідомлення → рядок питання «superseded» з пізнішим rev.
    await pb.run("agent.send", { threadId: sent.thread.id, text: "Інше питання" });
    await sync(pb.store, pa.store);
    await sync(pa.store, pb.store);
    for (const h of [pa, pb]) {
      const [view] = await h.run<QuestionView[]>("agent.question.list", { status: "all" });
      expect(view).toMatchObject({ status: "answered", answer: { optionIds: ["a"] } });
      const p = await new DbProposalStore(h.store).views();
      expect(p.map((x) => x.status).sort()).toEqual(["applied", "rejected"]);
    }
  });

  it("toQuestion ranks answered > expired > superseded > open", () => {
    const row = {
      id: "q",
      createdAt: 0,
      updatedAt: 0,
      rev: "r",
      deviceId: "d",
      isDeleted: false,
      threadId: "t",
      messageId: null,
      question: "?",
      optionsJson: '[{"id":"a","label":"A"},{"id":"b","label":"B"}]',
      multi: false,
      allowOther: false,
      expiresAt: "2026-12-14T12:00:00.000Z",
      defaultId: null,
      status: "superseded",
      answerJson: null,
      answeredAt: null,
      origin: "agent",
    } satisfies Row<typeof schema.agentQuestion>;
    const before = new Date("2026-12-14T11:00:00Z");
    const after = new Date("2026-12-14T13:00:00Z");
    expect(toQuestion(row, null, before).status).toBe("superseded");
    expect(toQuestion(row, null, after).status).toBe("expired");
    expect(toQuestion({ ...row, status: "open" }, null, before).status).toBe("open");
    const msg = { id: "m", answerJson: '{"optionIds":["b"]}', createdAt: 5 };
    expect(toQuestion(row, msg, after)).toMatchObject({
      status: "answered",
      answer: { optionIds: ["b"] },
      answeredAt: new Date(5).toISOString(),
      answerMessageId: "m",
    });
    expect(toQuestion({ ...row, optionsJson: "{bad" }, null, before).options).toEqual([]);
  });

  it("endOfLocalDay uses the local zone", () => {
    expect(endOfLocalDay(new Date("2026-12-14T10:00:00Z"), "Europe/Kyiv")).toBe(
      "2026-12-14T21:59:59.999Z",
    );
    expect(endOfLocalDay(new Date("2026-12-14T22:30:00Z"), "Europe/Kyiv")).toBe(
      "2026-12-15T21:59:59.999Z",
    );
    // Перехід на літній час: 29 березня 2026 у Києві о 03:00 → 04:00.
    expect(endOfLocalDay(new Date("2026-03-28T12:00:00Z"), "Europe/Kyiv")).toBe(
      "2026-03-28T21:59:59.999Z",
    );
    expect(endOfLocalDay(new Date("2026-06-01T12:00:00Z"), "Europe/Kyiv")).toBe(
      "2026-06-01T20:59:59.999Z",
    );
    expect(endOfLocalDay(new Date("2026-12-14T10:00:00Z"), "UTC")).toBe("2026-12-14T23:59:59.999Z");
  });
});
