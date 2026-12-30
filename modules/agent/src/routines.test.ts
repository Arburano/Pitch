import { Registry } from "@study/commands";
import { openStore } from "@study/db";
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
  return { run, files, system, calls: () => calls };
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
