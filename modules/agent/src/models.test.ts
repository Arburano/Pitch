import { type AnyCommand, Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import {
  type ChatModelInfo,
  MissingKey,
  type ModelProvider,
  NetworkError,
  QuotaExceeded,
  ScriptedChatLlm,
} from "@study/providers";
import { describe, expect, it } from "vitest";
import {
  type AgentCtx,
  type AgentError,
  type AgentModelHost,
  agentCommands,
  agentToolRegistry,
  type Message,
  type ModelsList,
  readModelSettings,
  type SendResult,
  type Thread,
} from "./index";

const NOW = Date.parse("2026-12-19T10:00:00Z");

async function harness(opts: { keys?: ModelProvider[]; offline?: boolean } = {}) {
  let now = NOW;
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const keys = new Set(opts.keys ?? ["gemini"]);
  const calls = { gemini: 0, groq: 0 };
  const used = new Map<string, ChatModelInfo>();
  const blocked = new Map<string, Date>();
  const failing = new Set<string>();
  const host: AgentModelHost = {
    hasKey: (p) => keys.has(p),
    async fetchGemini() {
      calls.gemini++;
      if (opts.offline) throw new NetworkError("offline");
      return [
        { id: "gemini-flash-latest", label: "Gemini Flash Latest", class: "free" },
        { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", class: "free" },
        { id: "gemma-3-27b-it", label: "Gemma 3 27B", class: "experimental" },
      ];
    },
    async fetchGroq() {
      calls.groq++;
      if (opts.offline) throw new NetworkError("offline");
      return [{ id: "llama-3.1-8b-instant", label: "Groq · Llama 3.1 8B" }];
    },
    llm(m) {
      used.set("last", m);
      return new ScriptedChatLlm([], {
        model: m.ref,
        fallback: () => {
          if (!keys.has(m.provider)) throw new MissingKey("no key");
          if (failing.has(m.ref)) throw new QuotaExceeded("q", new Date(NOW + 3_600_000));
          return { text: `answer from ${m.id}`, toolCalls: [] };
        },
      });
    },
    usage: (m) => ({
      usedToday: m.id === "gemini-flash-latest" ? 37 : 0,
      blockedUntil: blocked.get(m.ref) ?? null,
    }),
  };
  const tools = agentToolRegistry<unknown>([] as AnyCommand<unknown>[], store);
  const ctx: AgentCtx = {
    store,
    now: () => new Date(now),
    timeZone: "Europe/Kyiv",
    llm: new ScriptedChatLlm([], { model: "fallback" }),
    models: host,
    tools,
    toolCtx: {},
  };
  const agent = new Registry<AgentCtx>(agentCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await agent.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  return {
    store,
    run,
    calls,
    used,
    blocked,
    failing,
    keys,
    tick: (ms: number) => {
      now += ms;
    },
  };
}

describe("agent.models.list", () => {
  it("built-in list without a key, defaults Flash / Flash-Lite", async () => {
    const h = await harness({ keys: [] });
    const list = await h.run<ModelsList>("agent.models.list");
    expect(h.calls.gemini).toBe(0);
    expect(list.source).toBe("builtin");
    expect(list.chatModel).toBe("gemini:gemini-flash-latest");
    expect(list.backgroundModel).toBe("gemini:gemini-flash-lite-latest");
    expect(list.models.map((m) => m.ref)).toContain("groq:llama-3.3-70b-versatile");
    expect(list.models.every((m) => m.needsKey)).toBe(true);
    const refreshed = await h.run<ModelsList>("agent.models.list", { refresh: true });
    expect(refreshed.error).toEqual({ provider: "gemini", kind: "missing_key" });
  });

  it("fetches once, caches for 7 days, refresh asks again", async () => {
    const h = await harness({ keys: ["gemini", "groq"] });
    const first = await h.run<ModelsList>("agent.models.list");
    expect(first.source).toBe("api");
    expect(h.calls).toEqual({ gemini: 1, groq: 1 });
    expect(first.models.map((m) => m.ref)).toEqual([
      "gemini:gemini-flash-latest",
      "gemini:gemini-flash-lite-latest",
      "gemini:gemini-2.5-flash",
      "groq:llama-3.1-8b-instant",
    ]);
    const flash = first.models[0];
    expect(flash).toMatchObject({ usedToday: 37, needsKey: false, limit: { perDay: 250 } });

    h.tick(6 * 24 * 3_600_000);
    const cached = await h.run<ModelsList>("agent.models.list");
    expect(cached.source).toBe("cache");
    expect(h.calls.gemini).toBe(1);
    h.tick(2 * 24 * 3_600_000);
    await h.run("agent.models.list");
    expect(h.calls.gemini).toBe(2);
    await h.run("agent.models.list", { refresh: true });
    expect(h.calls.gemini).toBe(3);
  });

  it("offline: built-in list and an error kind, no exception", async () => {
    const h = await harness({ offline: true });
    const list = await h.run<ModelsList>("agent.models.list", { refresh: true });
    expect(list.source).toBe("builtin");
    expect(list.error).toEqual({ provider: "gemini", kind: "network" });
    expect(list.models.length).toBeGreaterThan(1);
  });

  it("experimental models only with the switch", async () => {
    const h = await harness();
    await h.run("agent.models.list");
    await expect(
      h.run("agent.settings.set", { chatModel: "gemini:gemma-3-27b-it" }),
    ).rejects.toThrow(/experimental/);
    await h.run("agent.settings.set", { experimental: true, chatModel: "gemini:gemma-3-27b-it" });
    const list = await h.run<ModelsList>("agent.models.list");
    expect(list.chatModel).toBe("gemini:gemma-3-27b-it");
    expect(list.models.find((m) => m.ref === "gemini:gemma-3-27b-it")?.hint).toBe("unknown-limits");
    // Switch off → the selection falls back to the default, nothing breaks.
    await h.run("agent.settings.set", { experimental: false });
    expect((await h.run<ModelsList>("agent.models.list")).chatModel).toBe(
      "gemini:gemini-flash-latest",
    );
  });
});

describe("agent.settings.set / agent.thread.set-model / agent.send", () => {
  it("rejects paid or unknown models", async () => {
    const h = await harness();
    await expect(
      h.run("agent.settings.set", { chatModel: "gemini:gemini-2.5-pro" }),
    ).rejects.toThrow(/free list/);
    await expect(h.run("agent.settings.set", { chatModel: "openai:gpt-5" })).rejects.toThrow();
    const s = await h.run<{ chatModel: string }>("agent.settings.set", {
      backgroundModel: "gemini:gemini-flash-latest",
    });
    expect(s.chatModel).toBe("gemini:gemini-flash-latest");
    expect((await readModelSettings(h.store)).backgroundModel).toBe("gemini:gemini-flash-latest");
  });

  it("thread override → global → fallback; reply records the model", async () => {
    const h = await harness({ keys: ["gemini", "groq"] });
    await h.run("agent.settings.set", { chatModel: "gemini:gemini-flash-lite-latest" });
    const a = await h.run<SendResult>("agent.send", { text: "привіт" });
    expect(a.reply.model).toBe("gemini:gemini-flash-lite-latest");
    expect(a.reply.text).toBe("answer from gemini-flash-lite-latest");

    const t = await h.run<{ thread: Thread }>("agent.thread.set-model", {
      threadId: a.thread.id,
      model: "groq:llama-3.3-70b-versatile",
    });
    expect(t.thread.model).toBe("groq:llama-3.3-70b-versatile");
    const b = await h.run<SendResult>("agent.send", { threadId: a.thread.id, text: "ще" });
    expect(b.reply.model).toBe("groq:llama-3.3-70b-versatile");

    await h.run("agent.thread.set-model", { threadId: a.thread.id, model: null });
    const c = await h.run<SendResult>("agent.send", { threadId: a.thread.id, text: "і ще" });
    expect(c.reply.model).toBe("gemini:gemini-flash-lite-latest");
    await expect(
      h.run("agent.thread.set-model", { threadId: "nope", model: null }),
    ).rejects.toThrow();
  });

  it("quota → error card suggests a free model to switch to", async () => {
    const h = await harness();
    h.failing.add("gemini:gemini-flash-latest");
    const err = (await h.run("agent.send", { text: "план" }).catch((e) => e)) as AgentError;
    expect(err.code).toBe("quota");
    const thread = await h.run<{ messages: Message[] }>("agent.thread.get", {
      id: err.threadId as string,
    });
    const trace = thread.messages.at(-1)?.trace[0];
    expect(trace).toMatchObject({
      kind: "error",
      code: "quota",
      model: "gemini:gemini-flash-latest",
      switchTo: { ref: "gemini:gemini-flash-lite-latest", label: "Gemini Flash-Lite" },
    });
    // Switch and retry: the answer comes from Flash-Lite.
    await h.run("agent.thread.set-model", {
      threadId: err.threadId,
      model: "gemini:gemini-flash-lite-latest",
    });
    const ok = await h.run<SendResult>("agent.send", { threadId: err.threadId, retry: true });
    expect(ok.reply.model).toBe("gemini:gemini-flash-lite-latest");

    // Nothing to switch to: every other model is blocked or has no key.
    h.blocked.set("gemini:gemini-flash-lite-latest", new Date(NOW + 60_000));
    h.failing.add("gemini:gemini-flash-lite-latest");
    const e2 = (await h.run("agent.send", { text: "x" }).catch((e) => e)) as AgentError;
    const t2 = await h.run<{ messages: Message[] }>("agent.thread.get", {
      id: e2.threadId as string,
    });
    expect(t2.messages.at(-1)?.trace[0]).not.toHaveProperty("switchTo");
  });

  it("names the provider in key errors", async () => {
    const h = await harness();
    await h.run("agent.settings.set", { chatModel: "groq:llama-3.3-70b-versatile" });
    const err = (await h.run("agent.send", { text: "x" }).catch((e) => e)) as AgentError;
    expect(err.code).toBe("missing_key");
    expect(err.message).toBe("Додайте ключ Groq в налаштуваннях.");
  });
});
