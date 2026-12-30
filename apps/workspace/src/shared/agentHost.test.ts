import type { ModelsList } from "@study/agent-module";
import {
  AgentError,
  exposedCommands,
  type Message,
  type ProposalView,
  type SendResult,
} from "@study/agent-module";
import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { type NotesCtx, notesCommands } from "@study/notes-module";
import { type ChatModelInfo, findModel } from "@study/providers";
import { MemoryFs } from "@study/vault";
import {
  type Project,
  type TaskView,
  type WorkspaceCtx,
  workspaceCommands,
} from "@study/workspace-module";
import initSqlJs from "sql.js";
import { afterEach, describe, expect, it } from "vitest";
import { createPersistedSql } from "../platform/sqlPersist";
import {
  AGENT_POLICY,
  createAgentHost,
  geminiKeyStore,
  groqKeyStore,
  setAgentLanguage,
} from "./agentHost";
import { createDemoLlm } from "./demoAgent";

const NOW = Date.parse("2026-12-14T10:00:00Z");

async function harness(
  opts: { demo?: boolean; fetch?: (url: string, init?: RequestInit) => Promise<Response> } = {},
) {
  const now = () => new Date(NOW);
  // Той самий sql.js, що й у браузері (mock-платформа), без збереження на диск.
  const SQL = await initSqlJs();
  const sql = createPersistedSql(
    new SQL.Database(),
    { load: async () => null, save: async () => {} },
    { delayMs: 60_000 },
  );
  const store = await openStore(sql.executor, { deviceKind: "pc", now: () => NOW });
  const notesCtx: NotesCtx = { fs: new MemoryFs(), root: "/vault", now };
  const wsCtx: WorkspaceCtx = { store, now, timeZone: "Europe/Kyiv" };
  const ws = new Registry(workspaceCommands);
  const notes = new Registry(notesCommands);
  const user = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = id.startsWith("notes.")
      ? await notes.invoke(id, input, notesCtx, { caller: "user" })
      : await ws.invoke(id, input, wsCtx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} not applied`);
    return r.output as T;
  };
  const host = createAgentHost({
    store,
    now,
    notesCtx: async () => notesCtx,
    demo: opts.demo === false ? null : createDemoLlm({ delayMs: 0, now }),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });
  const project = await user<Project>("ws.project.add", { name: "Minecraft Rust" });
  return { host, user, project };
}

const threadOf = async (h: Awaited<ReturnType<typeof harness>>) =>
  (await h.host.run<{ id: string }>("agent.thread.create", {})).id;

afterEach(async () => {
  setAgentLanguage("uk");
  await geminiKeyStore.attach(null);
  geminiKeyStore.set(null);
  await groqKeyStore.attach(null);
  groqKeyStore.set(null);
});

describe("agent host with the demo model", () => {
  it("turns 'create 3 tasks' into 3 proposals and applies them as agent tasks", async () => {
    const h = await harness();
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", {
      threadId,
      text: "створи 3 задачі для чанків у Minecraft Rust",
    });
    expect(r.proposals).toHaveLength(3);
    expect(r.proposals.every((p) => p.command === "ws.task.add")).toBe(true);
    expect(r.proposals[0]?.input).toMatchObject({ projectId: h.project.id });
    // Нічого не створено до підтвердження.
    expect(await h.user<TaskView[]>("ws.task.list", {})).toHaveLength(0);
    for (const p of r.proposals) await h.host.run("agent.proposal.apply", { id: p.id });
    const tasks = await h.user<TaskView[]>("ws.task.list", {});
    expect(tasks).toHaveLength(3);
    expect(tasks.every((x) => x.source === "agent" && x.projectId === h.project.id)).toBe(true);
    expect(await h.host.run<ProposalView[]>("agent.proposal.list", {})).toHaveLength(0);
  });

  it("rejecting leaves the data untouched", async () => {
    const h = await harness();
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", {
      threadId,
      text: "створи 2 задачі для чанків у Minecraft Rust",
    });
    expect(r.proposals).toHaveLength(2);
    for (const p of r.proposals) await h.host.run("agent.proposal.reject", { id: p.id });
    expect(await h.user<TaskView[]>("ws.task.list", {})).toHaveLength(0);
    const all = await h.host.run<ProposalView[]>("agent.proposal.list", { status: "all" });
    expect(all.map((p) => p.status)).toEqual(["rejected", "rejected"]);
  });

  it("applies an edited proposal as a user action and marks it applied", async () => {
    const h = await harness();
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", {
      threadId,
      text: "створи 1 задачу для чанків у Minecraft Rust",
    });
    const p = r.proposals[0] as ProposalView;
    const out = await h.host.applyEdited(
      p.id,
      { title: "Чанки 32×32", projectId: h.project.id, priority: 1 },
      (command, input) => h.user(command, input),
    );
    expect(out.proposal.status).toBe("applied");
    expect(out.proposal.decisionNote).toBe("edited");
    const [task] = await h.user<TaskView[]>("ws.task.list", {});
    expect(task).toMatchObject({ title: "Чанки 32×32", priority: 1, source: "user" });
    await expect(
      h.host.applyEdited(p.id, { title: "x" }, (c, i) => h.user(c, i)),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("plans the day from ws.today", async () => {
    const h = await harness();
    await h.user("ws.task.add", {
      title: "Замовити ламінат",
      dueDate: "2026-12-14",
      dueTime: "15:00",
    });
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", {
      threadId,
      text: "Сплануй мій день",
      context: [{ kind: "today", ref: "" }],
    });
    expect(r.reply.text).toContain("**15:00** — Замовити ламінат");
    expect(r.reply.trace[0]).toMatchObject({ kind: "tool", command: "ws.today", status: "done" });
  });

  it("finds notes and links them with [[…]] and trace refs", async () => {
    const h = await harness();
    await h.user("notes.create", {
      folder: "Minecraft Rust",
      title: "Формат чанків",
      body: "Чанк — колонка 16×16×256",
    });
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", {
      threadId,
      text: "Що я записав про чанки?",
    });
    expect(r.reply.text).toContain("[[Формат чанків]]");
    const trace = r.reply.trace[0] as Extract<Message["trace"][number], { kind: "tool" }>;
    expect(trace.refs?.[0]).toMatchObject({ kind: "note", ref: "Minecraft Rust/Формат чанків.md" });
  });

  it("answers in English when asked in English", async () => {
    setAgentLanguage("en");
    const h = await harness();
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", { threadId, text: "hello" });
    expect(r.reply.text).toContain("demo agent");
  });

  it("keeps the quota error in the thread with a retry time", async () => {
    const h = await harness();
    const threadId = await threadOf(h);
    const err = await h.host
      .run("agent.send", { threadId, text: "перевір ліміт" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect((err as AgentError).code).toBe("quota");
    expect((err as AgentError).retryAt?.getTime()).toBe(NOW + 60_000);
    const thread = await h.host.run<{ messages: Message[] }>("agent.thread.get", { id: threadId });
    expect(thread.messages.at(-1)?.trace[0]).toMatchObject({ kind: "error", code: "quota" });
  });
});

describe("agent host without a key", () => {
  it("reports missing_key when there is no demo model", async () => {
    const h = await harness({ demo: false });
    expect(h.host.llm.usesDemo).toBe(false);
    const threadId = await threadOf(h);
    await expect(h.host.run("agent.send", { threadId, text: "привіт" })).rejects.toMatchObject({
      code: "missing_key",
    });
  });

  it("switches from the demo model to Gemini once a key is set (memory only)", async () => {
    const h = await harness();
    expect(h.host.llm.usesDemo).toBe(true);
    geminiKeyStore.set("  AIza-test  ");
    expect(geminiKeyStore.has()).toBe(true);
    expect(h.host.llm.usesDemo).toBe(false);
    geminiKeyStore.set("");
    expect(geminiKeyStore.has()).toBe(false);
  });
});

describe("Gemini key in the system keychain", () => {
  const keychain = (initial: string | null = null, fail = false) => {
    let value = initial;
    const writes: (string | null)[] = [];
    return {
      writes,
      get value() {
        return value;
      },
      host: {
        get: async () => {
          if (fail) throw "secret store: the system keychain is locked or not accessible";
          return value;
        },
        set: async (_key: string, v: string | null) => {
          if (fail) throw "secret store: the system keychain failed";
          writes.push(v);
          value = v;
        },
      },
    };
  };

  it("loads the saved key on start and saves / forgets it through the keychain", async () => {
    const k = keychain("AIza-saved");
    await geminiKeyStore.attach(k.host);
    expect(geminiKeyStore.persistent()).toBe(true);
    expect(geminiKeyStore.has()).toBe(true);
    await geminiKeyStore.save("  AIza-new  ");
    expect(k.value).toBe("AIza-new");
    await geminiKeyStore.save(null);
    expect(geminiKeyStore.has()).toBe(false);
    expect(k.writes).toEqual(["AIza-new", null]);
  });

  it("keeps the key in memory when the keychain fails", async () => {
    const k = keychain(null, true);
    await expect(geminiKeyStore.attach(k.host)).rejects.toBeDefined();
    await expect(geminiKeyStore.save("AIza-x")).rejects.toBeDefined();
    expect(geminiKeyStore.has()).toBe(true);
  });

  it("is memory-only without a keychain (browser)", async () => {
    await geminiKeyStore.attach(null);
    expect(geminiKeyStore.persistent()).toBe(false);
    await geminiKeyStore.save("AIza-tab");
    expect(geminiKeyStore.has()).toBe(true);
  });
});

describe("agent tool policy", () => {
  it("never exposes project delete / restore, keeps the rest of ws.*", () => {
    const ids = exposedCommands(new Registry(workspaceCommands), AGENT_POLICY).map((c) => c.id);
    expect(ids).not.toContain("ws.project.delete");
    expect(ids).not.toContain("ws.project.restore");
    expect(ids).not.toContain("ws.task.quick");
    expect(ids).toContain("ws.project.add");
    expect(ids).toContain("ws.task.reorder");
  });
});

describe("agent models on the host (W8a)", () => {
  const model = (ref: string) => findModel([], ref) as ChatModelInfo;

  it("demo answers Gemini models without keys; a Groq model needs its key", async () => {
    const h = await harness();
    expect(h.host.models.available("gemini")).toBe(true);
    expect(h.host.models.available("groq")).toBe(false);
    const threadId = await threadOf(h);
    const r = await h.host.run<SendResult>("agent.send", { threadId, text: "hello" });
    expect(r.reply.model).toBe("demo");
    await h.host.run("agent.thread.set-model", {
      threadId,
      model: "groq:llama-3.3-70b-versatile",
    });
    const err = await h.host.run("agent.send", { threadId, text: "ще" }).catch((e: unknown) => e);
    expect((err as AgentError).code).toBe("missing_key");
    expect((err as AgentError).message).toContain("Groq");
  });

  it("the demo quota tries other free models, then shows the error", async () => {
    const h = await harness();
    const threadId = await threadOf(h);
    await h.host.run("agent.send", { threadId, text: "перевір ліміт" }).catch(() => {});
    const thread = await h.host.run<{ messages: Message[] }>("agent.thread.get", { id: threadId });
    expect(thread.messages.at(-1)?.trace[0]).toMatchObject({ kind: "error", code: "quota" });
    for (const ref of ["gemini:gemini-flash-latest", "gemini:gemini-flash-lite-latest"])
      expect(h.host.models.usage(model(ref)).blockedUntil).not.toBeNull();
  });

  it("routes Groq models to api.groq.com with the key only in the header", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const h = await harness({
      fetch: async (url, init) => {
        calls.push({ url, ...(init ? { init } : {}) });
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "Привіт" }, finish_reason: "stop" }],
          }),
          { status: 200 },
        );
      },
    });
    groqKeyStore.set("gsk-test");
    expect(h.host.models.usesDemo).toBe(false);
    const llm = h.host.models.llm(model("groq:llama-3.1-8b-instant"));
    expect(llm.model).toBe("groq:llama-3.1-8b-instant");
    const reply = await llm.chat({ system: "s", tools: [], turns: [{ role: "user", text: "hi" }] });
    expect(reply.text).toBe("Привіт");
    expect(calls[0]?.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0]?.url).not.toContain("gsk-test");
    expect(String(calls[0]?.init?.body)).not.toContain("gsk-test");
    expect(h.host.models.usage(model("groq:llama-3.1-8b-instant")).usedToday).toBe(1);
    // Gemini without its key: a clear missing-key error, not the demo.
    await expect(
      h.host.models.llm(model("gemini:gemini-flash-latest")).chat({
        system: "s",
        tools: [],
        turns: [],
      }),
    ).rejects.toMatchObject({ kind: "missing_key" });
  });

  it("lists the built-in models in the browser without a key", async () => {
    const h = await harness();
    const list = await h.host.run<ModelsList>("agent.models.list", { refresh: false });
    expect(list.source).toBe("builtin");
    expect(list.keys).toEqual({ gemini: false, groq: false });
    expect(list.models[0]?.ref).toBe("gemini:gemini-flash-latest");
  });
});
