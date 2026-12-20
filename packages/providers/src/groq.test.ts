import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RateLimiter } from "@study/core";
import { describe, expect, it } from "vitest";
import { BadResponse, InvalidKey, MissingKey, QuotaExceeded } from "./errors";
import { GroqChatLlm, groqChatBody, groqLimits } from "./groq";
import { type HttpClient, type HttpRequest, response } from "./http";
import { groqLimiterKey } from "./models";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "fixtures", "groq-chat", name), "utf8");

const now = new Date("2026-12-19T10:00:00Z");

function setup(file: string, status = 200, headers: Record<string, string> = {}) {
  const seen: HttpRequest[] = [];
  const http: HttpClient = {
    async request(req) {
      seen.push(req);
      return response(status, fixture(file), headers);
    },
  };
  const limiter = new RateLimiter(groqLimits(), undefined, () => now);
  const llm = (key: string | null = "gsk-test") =>
    new GroqChatLlm({
      http,
      apiKey: async () => key,
      limiter,
      model: "llama-3.3-70b-versatile",
      clock: () => now,
    });
  return { seen, limiter, llm };
}

describe("GroqChatLlm", () => {
  it("sends OpenAI-style tools and maps tool calls back", async () => {
    const { seen, limiter, llm } = setup("tool_call.json");
    const reply = await llm().chat({
      system: "sys",
      tools: [
        {
          name: "ws.task.list",
          description: "List tasks",
          parameters: {
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            properties: { date: { type: "string" } },
          },
        },
      ],
      turns: [{ role: "user", text: "Що сьогодні?" }],
    });
    expect(reply).toEqual({
      text: "",
      toolCalls: [{ id: "call_abc1", name: "ws.task.list", args: { date: "2026-12-19" } }],
    });
    const req = seen[0] as HttpRequest;
    expect(req.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(req.headers?.Authorization).toBe("Bearer gsk-test");
    expect(String(req.body)).not.toContain("gsk-test");
    const body = JSON.parse(String(req.body));
    expect(body.model).toBe("llama-3.3-70b-versatile");
    expect(body.tool_choice).toBe("auto");
    expect(body.tools[0]).toEqual({
      type: "function",
      function: {
        name: "ws__task__list",
        description: "List tasks",
        parameters: { type: "object", properties: { date: { type: "string" } } },
      },
    });
    expect(limiter.usedToday(groqLimiterKey("llama-3.3-70b-versatile"))).toBe(1);
  });

  it("serialises the tool loop history", () => {
    const { body } = groqChatBody(
      {
        system: "s",
        tools: [{ name: "ws.today", description: "Today", parameters: {} }],
        turns: [
          { role: "user", text: "hi" },
          {
            role: "assistant",
            text: "",
            toolCalls: [{ id: "call_1", name: "ws.today", args: {} }],
          },
          { role: "tool", results: [{ callId: "call_1", name: "ws.today", output: { n: 2 } }] },
        ],
      },
      "llama-3.1-8b-instant",
    );
    expect(body.messages).toEqual([
      { role: "system", content: "s" },
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "ws__today", arguments: "{}" } },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: '{"n":2}' },
    ]);
  });

  it("parses text and maps errors", async () => {
    expect(await setup("text.json").llm().chat({ system: "s", tools: [], turns: [] })).toEqual({
      text: "Сьогодні 3 задачі.",
      toolCalls: [],
    });
    const req = { system: "s", tools: [], turns: [] };
    const limited = setup("rate_limit.json", 429, { "retry-after": "86" });
    const err = await limited
      .llm()
      .chat(req)
      .catch((e) => e);
    expect(err).toBeInstanceOf(QuotaExceeded);
    expect((err as QuotaExceeded).retryAt).toEqual(new Date(now.getTime() + 86_000));
    // Blocked now: no request goes out.
    await expect(limited.llm().chat(req)).rejects.toBeInstanceOf(QuotaExceeded);
    expect(limited.seen).toHaveLength(1);

    const reset = setup("rate_limit.json", 429, { "x-ratelimit-reset-requests": "2m0.5s" });
    const e2 = (await reset
      .llm()
      .chat(req)
      .catch((e) => e)) as QuotaExceeded;
    expect(e2.retryAt).toEqual(new Date(now.getTime() + 120_500));

    await expect(setup("invalid_key.json", 401).llm().chat(req)).rejects.toBeInstanceOf(InvalidKey);
    await expect(setup("text.json").llm(null).chat(req)).rejects.toBeInstanceOf(MissingKey);
  });

  it("refuses models outside the free list", () => {
    const http: HttpClient = { request: async () => response(200, "{}") };
    expect(
      () =>
        new GroqChatLlm({
          http,
          apiKey: async () => "k",
          limiter: new RateLimiter(groqLimits()),
          model: "some-paid-model",
        }),
    ).toThrow(BadResponse);
  });
});
