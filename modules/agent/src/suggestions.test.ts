import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { ScriptedChatLlm } from "@study/providers";
import { MemoryFs } from "@study/vault";
import { workspaceCommands } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { agentCommands } from "./commands";
import { vaultAgentFiles } from "./files";
import { type Suggestion, suggestMute } from "./suggestions";
import type { AgentCtx } from "./types";

async function harness(replies: string[]) {
  let time = Date.parse("2026-12-30T07:00:00Z");
  const now = () => time;
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now });
  const files = vaultAgentFiles(new MemoryFs(), "/notes");
  const asked: string[] = [];
  const llm = new ScriptedChatLlm([], {
    fallback: (req) => {
      asked.push(req.turns.map((t) => ("text" in t ? t.text : "")).join("\n"));
      return { text: replies.shift() ?? "", toolCalls: [] };
    },
  });
  const ctx: AgentCtx = {
    store,
    now: () => new Date(time),
    timeZone: "Europe/Kyiv",
    llm,
    files,
    sleep: async () => {},
    tools: new Registry(workspaceCommands),
    toolCtx: { store, now: () => new Date(time) },
  };
  const registry = new Registry(agentCommands);
  const run = async <T>(id: string, input: unknown = {}) => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(r.status);
    return r.output as T;
  };
  const get = async (generate: boolean) =>
    (await run<{ items: Suggestion[] }>("agent.suggest.get", { generate })).items;
  return { run, get, files, asked, wait: (hours: number) => (time += hours * 3_600_000) };
}

describe("suggestions", () => {
  it("asks the model once per time slot and logs what was shown and tapped", async () => {
    const h = await harness(['["Що зробити зранку?"]', '```json\n["Підсумуй день"]\n```']);
    const first = await h.get(true);
    expect(first.map((s) => s.text)).toEqual(["Що зробити зранку?"]);
    expect(await h.get(true)).toEqual(first);
    expect(h.asked).toHaveLength(1);
    await h.run("agent.suggest.click", { id: first[0]?.id });
    const log = (await h.files.read("suggestions.md")) ?? "";
    expect(log).toContain("2026-12-30 09:00 | показано | Що зробити зранку?");
    expect(log).toContain("2026-12-30 09:00 | натиснуто | Що зробити зранку?");
    h.wait(10);
    expect((await h.get(true)).map((s) => s.text)).toEqual(["Підсумуй день"]);
  });

  it("falls back to local suggestions without a model", async () => {
    const h = await harness([]);
    expect((await h.get(false))[0]).toMatchObject({ text: "Спланувати день", action: "plan" });
    expect(h.asked).toHaveLength(0);
  });

  it("builds the digest from taps only and keeps the owner's do-not-suggest list", async () => {
    const h = await harness(['["А", "Б"]', "- зранку: А", "- ще раз: А"]);
    const [a] = await h.get(true);
    await h.run("agent.suggest.click", { id: a?.id });
    await suggestMute.run({ topic: "спорт" }, { agentFiles: h.files }, {} as never);
    expect(await h.run("agent.suggest.digest")).toEqual({ updated: true });
    expect(h.asked.at(-1)).toContain("| А");
    expect(h.asked.at(-1)).not.toContain("| Б");
    expect(await h.run("agent.suggest.digest")).toEqual({ updated: false });
    await h.run("agent.suggest.digest", { force: true });
    const digest = (await h.files.read("interests.md")) ?? "";
    expect(digest).toContain("ще раз: А");
    expect(digest).toContain("## Не пропонувати\n\n- спорт");
  });
});
