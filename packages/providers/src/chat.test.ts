import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RateLimiter } from "@study/core";
import { beforeEach, describe, expect, it } from "vitest";
import { GeminiChatLlm, parseGeminiChat, ScriptedChatLlm } from "./chat";
import { BadResponse, InvalidKey, MissingKey, QuotaExceeded } from "./errors";
import { GEMINI_TOOL_NAME, geminiToolName, toGeminiSchema } from "./geminiSchema";
import { type HttpClient, type HttpRequest, response } from "./http";
import { GEMINI_MODELS, geminiLimiterKey, geminiLimits } from "./llm";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "fixtures", "gemini-chat", name), "utf8");

describe("toGeminiSchema", () => {
  it("maps zod JSON schema to the OpenAPI subset", () => {
    // z.toJSONSchema(z.object({ title: z.string().trim().min(1).max(500).describe(…), … }), { io: "input" })
    const schema = {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 500, description: "task title" },
        projectId: { type: ["string", "null"] },
        priority: { default: 4, type: "integer", minimum: 1, maximum: 4 },
        status: { default: "todo", type: "string", enum: ["todo", "doing"] },
        kind: { type: "string", const: "note" },
        dueDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        reminders: {
          type: "array",
          items: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        links: {
          type: "array",
          items: {
            type: "object",
            properties: { ref: { type: "string" }, title: { default: "", type: "string" } },
            required: ["ref"],
          },
        },
        meta: {
          type: "object",
          propertyNames: { type: "string" },
          additionalProperties: { type: "string" },
        },
        flag: { type: "boolean" },
        level: {
          anyOf: [
            { type: "number", const: 1 },
            { type: "number", const: 2 },
          ],
        },
      },
      required: ["title", "kind"],
    };
    expect(toGeminiSchema(schema)).toEqual({
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "task title", minLength: 1, maxLength: 500 },
        projectId: { type: "STRING", nullable: true },
        priority: { type: "INTEGER", minimum: 1, maximum: 4 },
        status: { type: "STRING", enum: ["todo", "doing"], format: "enum" },
        kind: { type: "STRING", enum: ["note"], format: "enum" },
        dueDate: { type: "STRING" },
        reminders: { type: "ARRAY", items: { type: "INTEGER", minimum: 0 } },
        links: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { ref: { type: "STRING" }, title: { type: "STRING" } },
            required: ["ref"],
          },
        },
        meta: { type: "OBJECT" },
        flag: { type: "BOOLEAN" },
        level: {
          anyOf: [
            { type: "NUMBER", description: "one of 1" },
            { type: "NUMBER", description: "one of 2" },
          ],
        },
      },
      required: ["title", "kind"],
    });
  });

  it("drops unsupported keywords and resolves $defs", () => {
    const out = toGeminiSchema({
      type: "object",
      additionalProperties: false,
      properties: {
        a: { $ref: "#/$defs/A" },
        b: { type: ["integer", "null"], exclusiveMinimum: 0, default: 3 },
        c: { $ref: "#/$defs/missing" },
        d: { enum: [1, 2, null] },
      },
      required: ["a", "zzz"],
      $defs: { A: { type: "string", format: "email", pattern: "x" } },
    });
    expect(out).toEqual({
      type: "OBJECT",
      properties: {
        a: { type: "STRING" },
        b: { type: "INTEGER", nullable: true },
        c: { type: "STRING" },
        d: { type: "NUMBER", nullable: true, description: "one of 1, 2" },
      },
      required: ["a"],
    });
  });

  it("stops on recursive refs", () => {
    const out = toGeminiSchema({
      $ref: "#/$defs/Node",
      $defs: { Node: { type: "object", properties: { child: { $ref: "#/$defs/Node" } } } },
    });
    expect(JSON.stringify(out)).toContain('"type":"STRING"');
  });

  it("makes tool names Gemini-safe", () => {
    expect(geminiToolName("ws.task.add")).toBe("ws__task__add");
    expect(geminiToolName("notes.folder-list")).toBe("notes__folder_list");
    expect(geminiToolName("1bad name")).toBe("_1bad_name");
    expect(GEMINI_TOOL_NAME.test(geminiToolName("x".repeat(100)))).toBe(true);
  });
});

describe("GeminiChatLlm", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  let limiter: RateLimiter;
  let last: HttpRequest | undefined;

  beforeEach(() => {
    limiter = new RateLimiter(geminiLimits(), undefined, () => now);
    last = undefined;
  });

  const http = (file: string, status = 200): HttpClient => ({
    request: async (req) => {
      last = req;
      return response(status, fixture(file), { "content-type": "application/json" });
    },
  });
  const llm = (client: HttpClient, key: string | null = "test-key") =>
    new GeminiChatLlm({ http: client, apiKey: async () => key, limiter, clock: () => now });

  const tools = [
    {
      name: "notes__search",
      description: "Search notes",
      parameters: { type: "object", properties: { query: { type: "string" } }, required: [] },
    },
    { name: "ws__today", description: "Today", parameters: { type: "object", properties: {} } },
  ];

  it("sends function declarations and history, parses function calls", async () => {
    const reply = await llm(http("function_call.json")).chat({
      system: "sys",
      tools,
      turns: [
        { role: "user", text: "Що я писав про чанки?" },
        {
          role: "assistant",
          text: "",
          toolCalls: [{ id: "call-0", name: "ws__today", args: {}, signature: "old" }],
        },
        {
          role: "tool",
          results: [{ callId: "call-0", name: "ws__today", output: { data: "[]" } }],
        },
      ],
    });
    expect(reply).toEqual({
      text: "",
      toolCalls: [
        {
          id: "call-0",
          name: "notes__search",
          args: { query: "чанки", limit: 5 },
          signature: "c2lnLTE=",
        },
        { id: "call-1", name: "ws__today", args: {} },
      ],
    });
    expect(last?.url.endsWith("gemini-flash-latest:generateContent")).toBe(true);
    expect(last?.headers?.["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(String(last?.body));
    expect(String(last?.body)).not.toContain("test-key");
    expect(body.systemInstruction.parts[0].text).toBe("sys");
    expect(body.tools[0].functionDeclarations).toEqual([
      {
        name: "notes__search",
        description: "Search notes",
        parameters: { type: "OBJECT", properties: { query: { type: "STRING" } } },
      },
      { name: "ws__today", description: "Today" },
    ]);
    expect(body.toolConfig.functionCallingConfig.mode).toBe("AUTO");
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "Що я писав про чанки?" }] },
      {
        role: "model",
        parts: [{ functionCall: { name: "ws__today", args: {} }, thoughtSignature: "old" }],
      },
      {
        role: "user",
        parts: [{ functionResponse: { name: "ws__today", response: { data: "[]" } } }],
      },
    ]);
    expect(limiter.usedToday(geminiLimiterKey(GEMINI_MODELS.flash))).toBe(1);
  });

  it("parses a final text answer", async () => {
    const reply = await llm(http("text.json")).chat({ system: "s", tools: [], turns: [] });
    expect(reply).toEqual({ text: "Знайшов 2 нотатки: [[Чанки]] і [[RAG]].", toolCalls: [] });
    expect(JSON.parse(String(last?.body)).tools).toBeUndefined();
  });

  it("maps errors: quota, invalid key, missing key, malformed call", async () => {
    const req = { system: "s", tools: [], turns: [] };
    const quota = await llm(http("quota.json", 429))
      .chat(req)
      .catch((e) => e);
    expect(quota).toBeInstanceOf(QuotaExceeded);
    expect((quota as QuotaExceeded).retryAt).toEqual(new Date(now.getTime() + 34_000));
    // The limiter is blocked now: the next call waits without a request.
    last = undefined;
    await expect(llm(http("text.json")).chat(req)).rejects.toBeInstanceOf(QuotaExceeded);
    expect(last).toBeUndefined();

    limiter = new RateLimiter(geminiLimits(), undefined, () => now);
    await expect(llm(http("invalid_key.json", 400)).chat(req)).rejects.toBeInstanceOf(InvalidKey);
    await expect(llm(http("text.json"), null).chat(req)).rejects.toBeInstanceOf(MissingKey);
    await expect(llm(http("malformed.json")).chat(req)).rejects.toBeInstanceOf(BadResponse);
  });

  it("maps Gemini names back to the caller's tool names", () => {
    const reply = parseGeminiChat(
      JSON.parse(fixture("function_call.json")),
      new Map([["ws__today", "ws.today"]]),
    );
    expect(reply.toolCalls.map((c) => c.name)).toEqual(["notes__search", "ws.today"]);
  });
});

describe("ScriptedChatLlm", () => {
  it("replays steps, records requests and stops at the end", async () => {
    const llm = new ScriptedChatLlm([
      { text: "", toolCalls: [{ id: "1", name: "ws__today", args: {} }] },
      (req) => ({ text: `turns: ${req.turns.length}`, toolCalls: [] }),
    ]);
    const req = { system: "s", tools: [], turns: [{ role: "user" as const, text: "hi" }] };
    expect((await llm.chat(req)).toolCalls).toHaveLength(1);
    expect((await llm.chat(req)).text).toBe("turns: 1");
    expect(llm.requests).toHaveLength(2);
    await expect(llm.chat(req)).rejects.toBeInstanceOf(BadResponse);
    const demo = new ScriptedChatLlm([], { fallback: () => ({ text: "demo", toolCalls: [] }) });
    expect((await demo.chat(req)).text).toBe("demo");
  });
});
