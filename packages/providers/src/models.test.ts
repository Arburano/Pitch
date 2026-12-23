import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InvalidKey, MissingKey } from "./errors";
import { type HttpClient, type HttpRequest, response } from "./http";
import {
  BUILTIN_CHAT_MODELS,
  buildCatalog,
  classifyGeminiModel,
  DEFAULT_BACKGROUND_MODEL,
  DEFAULT_CHAT_MODEL,
  findModel,
  geminiModelLimit,
  listGeminiModels,
  listGroqModels,
  modelLimiterKey,
  parseModelRef,
} from "./models";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "fixtures", "models", name), "utf8");

function recorder(pages: Array<[number, string]>) {
  const seen: HttpRequest[] = [];
  const http: HttpClient = {
    async request(req) {
      seen.push(req);
      const [status, body] = pages[seen.length - 1] ?? [500, "{}"];
      return response(status, body);
    },
  };
  return { http, seen };
}

describe("model refs", () => {
  it("parses provider:id and bare gemini ids", () => {
    expect(parseModelRef("gemini:gemini-flash-latest")).toEqual({
      provider: "gemini",
      id: "gemini-flash-latest",
    });
    expect(parseModelRef("groq:openai/gpt-oss-120b")).toEqual({
      provider: "groq",
      id: "openai/gpt-oss-120b",
    });
    expect(parseModelRef("gemini-2.5-flash")).toEqual({
      provider: "gemini",
      id: "gemini-2.5-flash",
    });
    expect(parseModelRef("openai:gpt-5")).toBeNull();
    expect(DEFAULT_CHAT_MODEL).toBe("gemini:gemini-flash-latest");
    expect(DEFAULT_BACKGROUND_MODEL).toBe("gemini:gemini-flash-lite-latest");
  });
});

describe("classifyGeminiModel", () => {
  it("keeps the free-tier allowlist, hides pro/image/tts/live/embedding", () => {
    const gen = ["generateContent"];
    expect(classifyGeminiModel("gemini-flash-latest", gen)).toBe("free");
    expect(classifyGeminiModel("gemini-flash-lite-latest", gen)).toBe("free");
    expect(classifyGeminiModel("gemini-2.5-flash", gen)).toBe("free");
    expect(classifyGeminiModel("gemini-2.5-flash-lite", gen)).toBe("free");
    expect(classifyGeminiModel("gemini-3-flash-preview", gen)).toBe("free");
    expect(classifyGeminiModel("gemini-2.5-pro", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-pro-latest", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-2.5-flash-image", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-2.5-flash-preview-tts", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-live-2.5-flash", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-embedding-001", gen)).toBeNull();
    expect(classifyGeminiModel("gemini-2.5-flash", ["countTokens"])).toBeNull();
    expect(classifyGeminiModel("gemma-3-27b-it", gen)).toBe("experimental");
  });

  it("gives limits by family, conservative for unknown", () => {
    expect(geminiModelLimit("gemini-flash-latest")).toEqual({ perMinute: 10, perDay: 250 });
    expect(geminiModelLimit("gemini-2.5-flash-lite")).toEqual({ perMinute: 15, perDay: 1000 });
    expect(geminiModelLimit("gemma-3-27b-it")).toEqual({ perMinute: 5, perDay: 100 });
  });
});

describe("listGeminiModels", () => {
  it("reads all pages with the key in a header, filters the list", async () => {
    const { http, seen } = recorder([
      [200, fixture("gemini-models.json")],
      [200, fixture("gemini-models-2.json")],
    ]);
    const models = await listGeminiModels({ http, apiKey: async () => "test-key" });
    expect(seen).toHaveLength(2);
    expect(seen[0]?.headers?.["x-goog-api-key"]).toBe("test-key");
    expect(seen[0]?.url).not.toContain("test-key");
    expect(seen[1]?.url).toContain("pageToken=page-2");
    expect(models.map((m) => `${m.id}:${m.class}`)).toEqual([
      "gemini-2.5-flash:free",
      "gemini-2.5-flash-lite:free",
      "gemini-flash-latest:free",
      "gemini-flash-lite-latest:free",
      "gemini-3-flash-preview:free",
      "gemma-3-27b-it:experimental",
    ]);
  });

  it("maps errors", async () => {
    const bad = recorder([[400, '{"error":{"message":"API key not valid"}}']]);
    await expect(
      listGeminiModels({ http: bad.http, apiKey: async () => "k" }),
    ).rejects.toBeInstanceOf(Error);
    const denied = recorder([[403, "{}"]]);
    await expect(
      listGeminiModels({ http: denied.http, apiKey: async () => "k" }),
    ).rejects.toBeInstanceOf(InvalidKey);
    await expect(
      listGeminiModels({ http: denied.http, apiKey: async () => null }),
    ).rejects.toBeInstanceOf(MissingKey);
  });
});

describe("listGroqModels", () => {
  it("intersects the API list with the free tool-capable allowlist", async () => {
    const { http, seen } = recorder([[200, fixture("groq-models.json")]]);
    const models = await listGroqModels({ http, apiKey: async () => "gsk-test" });
    expect(seen[0]?.headers?.Authorization).toBe("Bearer gsk-test");
    expect(models.map((m) => m.id)).toEqual(["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]);
  });
});

describe("buildCatalog", () => {
  it("falls back to the built-in list", () => {
    const c = buildCatalog({ gemini: null, groq: null, experimental: false });
    expect(c.map((m) => m.ref)).toEqual(BUILTIN_CHAT_MODELS.map((m) => m.ref));
    expect(c.every((m) => !m.experimental)).toBe(true);
  });

  it("adds API models, experimental only with the switch", () => {
    const gemini = [
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", class: "free" as const },
      { id: "gemma-3-27b-it", label: "Gemma 3 27B", class: "experimental" as const },
    ];
    const groq = [{ id: "llama-3.1-8b-instant", label: "x" }];
    const off = buildCatalog({ gemini, groq, experimental: false });
    expect(off.map((m) => m.ref)).toEqual([
      "gemini:gemini-flash-latest",
      "gemini:gemini-flash-lite-latest",
      "gemini:gemini-2.5-flash",
      "groq:llama-3.1-8b-instant",
    ]);
    const on = buildCatalog({ gemini, groq, experimental: true });
    const gemma = findModel(on, "gemini:gemma-3-27b-it");
    expect(gemma?.experimental).toBe(true);
    expect(gemma?.hint).toBe("unknown-limits");
    expect(findModel(off, "gemini:gemma-3-27b-it")).toBeNull();
    expect(findModel(off, "gemini:gemini-2.5-pro")).toBeNull();
    // Built-in models are always resolvable (an old setting or another device).
    expect(findModel([], "groq:llama-3.3-70b-versatile")?.limit.perDay).toBe(1000);
    expect(modelLimiterKey({ provider: "groq", id: "llama-3.1-8b-instant" })).toBe(
      "groq.llama-3.1-8b-instant",
    );
  });
});
