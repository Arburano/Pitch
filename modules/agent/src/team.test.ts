import { Registry } from "@study/commands";
import { createRepository, openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { type ChatRequest, ScriptedChatLlm } from "@study/providers";
import { MemoryFs } from "@study/vault";
import { workspaceCommands } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { agentCommands, agentToolRegistry } from "./commands";
import { type ConnectorHost, connectorCommands } from "./connectors";
import { vaultAgentFiles } from "./files";
import type { AgentCtx } from "./types";

const NOW = Date.parse("2026-12-30T07:00:00Z");
type Reply = { text: string; toolCalls: { id: string; name: string; args: object }[] };
const say = (text: string): Reply => ({ text, toolCalls: [] });
const use = (name: string, args: object): Reply => ({
  text: "",
  toolCalls: [{ id: name, name, args }],
});

async function harness(replies: Reply[], connectors?: ConnectorHost) {
  const now = () => NOW;
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now });
  const files = vaultAgentFiles(new MemoryFs(), "/notes");
  const seen: ChatRequest[] = [];
  const llm = new ScriptedChatLlm([], {
    fallback: (req) => {
      seen.push(structuredClone(req));
      return (replies.shift() ?? say("")) as never;
    },
  });
  const tools = agentToolRegistry(
    [...workspaceCommands, ...connectorCommands] as never,
    store,
    () => new Date(NOW),
  );
  const ctx: AgentCtx = {
    store,
    now: () => new Date(NOW),
    timeZone: "Europe/Kyiv",
    llm,
    files,
    sleep: async () => {},
    tools: tools as never,
    toolCtx: { store, now: () => new Date(NOW), connectors },
  };
  const registry = new Registry(agentCommands);
  const run = async <T>(id: string, input: unknown = {}) => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(r.status);
    return r.output as T;
  };
  return { run, store, files, seen };
}

const coach = {
  name: "Тренер",
  color: "red",
  role: "спорт",
  instructions: "Мій soul тренера",
};
const toolNames = (r: ChatRequest | undefined) => (r?.tools ?? []).map((t) => t.name).join(" ");
type Sent = { reply: { text: string; trace: { label: string }[] }; proposals: unknown[] };

describe("team lead", () => {
  it("delegates to a team agent that has its own soul and shares the owner files", async () => {
    const h = await harness([
      use("agent__delegate", { agent: "Тренер", task: "склади розминку" }),
      say("Розминка: 5 хвилин."),
      say("Тренер радить 5 хвилин."),
    ]);
    await createRepository(h.store, schema.agentProfile).insert(coach);
    await h.files.write("soul.md", "Характер Іскри");
    await h.files.write("user.md", "Мене звати Саша");
    const sent = await h.run<Sent>("agent.send", { text: "розминка?" });
    const [lead, member] = h.seen;
    expect(lead?.system).toContain("Характер Іскри");
    expect(lead?.system).toContain("Тренер — спорт");
    expect(member?.system).toContain("Мій soul тренера");
    expect(member?.system).toContain("Мене звати Саша");
    expect(member?.system).not.toContain("Характер Іскри");
    expect(toolNames(member)).not.toMatch(/agent__delegate|ws__agent/);
    expect(sent.reply.text).toBe("Тренер радить 5 хвилин.");
    expect(sent.reply.trace.map((t) => t.label)).toContain("Доручив: Тренер");
  });

  it("creates an agent only as a proposal", async () => {
    const h = await harness([
      use("ws__agent__add", { name: "Кухар", shape: "circle", instructions: "# Роль" }),
      say("Запропонував."),
    ]);
    const sent = await h.run<Sent>("agent.send", { text: "створи кухаря" });
    expect(sent.proposals).toHaveLength(1);
    expect(await createRepository(h.store, schema.agentProfile).list()).toEqual([]);
  });
});

describe("connectors", () => {
  const calls: string[] = [];
  const host: ConnectorHost = {
    processes: true,
    list: async () => [
      {
        id: "c1",
        name: "gh",
        kind: "cli",
        url: "",
        command: "gh",
        args: [],
        auto: ["issues"],
        hasToken: false,
      },
    ],
    save: async () => {
      throw new Error("unused");
    },
    remove: async () => {},
    tools: async () => [],
    call: async (_id, tool) => {
      calls.push(tool);
      return `answer of ${tool}`;
    },
  };

  it("reads only allowed tools; everything else waits for the owner", async () => {
    calls.length = 0;
    const h = await harness(
      [
        use("connectors__read", { connector: "gh", tool: "delete" }),
        use("connectors__call", { connector: "gh", tool: "delete" }),
        say("Чекаю підтвердження."),
      ],
      host,
    );
    const sent = await h.run<Sent & { thread: { id: string }; proposals: { id: string }[] }>(
      "agent.send",
      { text: "видали" },
    );
    expect(calls).toEqual([]);
    expect(sent.proposals).toHaveLength(1);
    await h.run("agent.proposal.apply", { id: sent.proposals[0]?.id });
    expect(calls).toEqual(["delete"]);
    const thread = await h.run<{ messages: { text: string }[] }>("agent.thread.get", {
      id: sent.thread.id,
    });
    expect(thread.messages.at(-1)?.text).toContain("answer of delete");
  });

  it("hides connector tools when nothing is connected", async () => {
    const h = await harness([say("ок")]);
    await h.run("agent.send", { text: "привіт" });
    expect(toolNames(h.seen[0])).not.toContain("connectors__");
  });
});
