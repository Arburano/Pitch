import { Registry } from "@study/commands";
import { createRepository, openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { NetworkError, ScriptedChatLlm } from "@study/providers";
import { MemoryFs } from "@study/vault";
import { workspaceCommands } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { agentCommands } from "./commands";
import { vaultAgentFiles } from "./files";
import type { AgentCtx } from "./types";

const NOW = Date.parse("2026-12-30T07:00:00Z");

async function harness(replies: string[], failures = 0) {
  const now = () => NOW;
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now });
  const files = vaultAgentFiles(new MemoryFs(), "/notes");
  const system: string[] = [];
  let calls = 0;
  const llm = new ScriptedChatLlm([], {
    fallback: (req) => {
      system.push(req.system);
      if (calls++ < failures) throw new NetworkError("down");
      return { text: replies.shift() ?? "", toolCalls: [] };
    },
  });
  const ctx: AgentCtx = {
    store,
    now: () => new Date(NOW),
    timeZone: "Europe/Kyiv",
    llm,
    files,
    sleep: async () => {},
    tools: new Registry(workspaceCommands),
    toolCtx: { store, now: () => new Date(NOW) },
  };
  const registry = new Registry(agentCommands);
  const run = async <T>(id: string, input: unknown = {}) => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(r.status);
    return r.output as T;
  };
  return { run, files, system, ctx, calls: () => calls };
}

describe("agent routines", () => {
  it("updates the memory once a day, keeps the previous copy and logs it", async () => {
    const h = await harness(["- Ціль: курс LLM", "- Друга версія"]);
    expect(await h.run("agent.memory.update")).toMatchObject({ updated: true });
    expect(await h.files.read("memory.md")).toBe(
      "<!-- updated: 2026-12-30 -->\n- Ціль: курс LLM\n",
    );
    expect(await h.files.read("soul.md")).toContain("Душа агента");
    expect(await h.files.read("logs/2026-12-30.md")).toContain("пам'ять оновлено");
    expect(await h.run("agent.memory.update")).toMatchObject({ updated: false });
    await h.run("agent.memory.update", { force: true });
    expect(await h.files.read("memory.prev.md")).toContain("курс LLM");
  });

  it("writes the morning message once, with the soul in the system prompt", async () => {
    const h = await harness(["Почни з курсу LLM."], 2);
    const first = await h.run<{ posted: boolean; threadId: string }>("agent.proactive.morning", {
      threadTitle: "Ранок",
    });
    expect(first.posted).toBe(true);
    expect(h.calls()).toBe(3); // two retries of the same model
    expect(h.system.at(-1)).toContain("Іскра");
    const thread = await h.run<{ messages: { text: string }[] }>("agent.thread.get", {
      id: first.threadId,
    });
    expect(thread.messages.map((m) => m.text)).toEqual(["Почни з курсу LLM."]);
    expect(await h.run("agent.proactive.morning", { threadTitle: "Ранок" })).toEqual({
      posted: false,
    });
  });

  it("puts soul and memory into the chat prompt", async () => {
    const h = await harness(["ок"]);
    await h.files.write("memory.md", "Любить ранкові тренування");
    await h.run("agent.send", { text: "привіт" });
    expect(h.system.at(-1)).toContain("Любить ранкові тренування");
  });
});

describe("agent team", () => {
  it("answers as the team agent of the conversation", async () => {
    const h = await harness(["ок"]);
    const profile = await createRepository(h.ctx.store, schema.agentProfile).insert({
      name: "Тренер",
      color: "red",
      role: "спорт",
      instructions: "Коротко про тренування.",
    });
    await h.files.write("user.md", "Мене звати Саша");
    const thread = await h.run<{ id: string }>("agent.thread.create", { agentId: profile.id });
    await h.run("agent.send", { threadId: thread.id, text: "привіт" });
    expect(h.system.at(-1)).toContain('you are "Тренер"');
    expect(h.system.at(-1)).toContain("Коротко про тренування.");
    expect(h.system.at(-1)).toContain("Мене звати Саша");
  });
});

describe("agent usage report", () => {
  it("lists used models with their limits and saves usage.md", async () => {
    const h = await harness([]);
    h.ctx.models = {
      hasKey: () => true,
      fetchGemini: async () => [],
      fetchGroq: async () => [],
      llm: () => h.ctx.llm,
      usage: () => ({ usedToday: 3, blockedUntil: null }),
      history: () => ({ lastMinute: 1, days: [3, 0, 2], resetAt: new Date(NOW + 3_600_000) }),
    };
    const { models } = await h.run<{ models: { today: number; perDay: number }[] }>(
      "agent.usage.report",
    );
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]).toMatchObject({ today: 3 });
    expect(await h.files.read("usage.md")).toContain("3 / ");
    const { paths } = await h.run<{ paths: string[] }>("agent.files.list");
    expect(paths).toEqual([
      "Agent/soul.md",
      "Agent/user.md",
      "Agent/memory.md",
      "Agent/tools.md",
      "Agent/usage.md",
    ]);
  });
});
