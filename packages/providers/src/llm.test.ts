import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RateLimiter } from "@study/core";
import { beforeEach, describe, expect, it } from "vitest";
import { ContentBlocked, InvalidKey, MissingKey, QuotaExceeded } from "./errors";
import { type HttpClient, type HttpRequest, response } from "./http";
import { GEMINI_MODELS, GeminiLlm, geminiLimiterKey, geminiLimits } from "./llm";
import { parseGroq } from "./transcriber";

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "..", "fixtures", "gemini", name), "utf8");

describe("GeminiLlm", () => {
  const now = new Date("2026-12-06T12:00:00Z");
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
    new GeminiLlm({ http: client, apiKey: async () => key, limiter, clock: () => now });
  const call = (l: GeminiLlm) =>
    l.generateJson({
      system: "sys",
      prompt: "Content: hi",
      schema: { type: "OBJECT", properties: { contentType: {} } },
    });
  const flashKey = geminiLimiterKey(GEMINI_MODELS.flash);

  it("sends a structured-output request and parses the JSON text", async () => {
    const out = await call(llm(http("ok.json")));
    expect(out.title).toBe("Аукціон наосліп");
    expect(last?.url.endsWith("gemini-flash-latest:generateContent")).toBe(true);
    expect(last?.headers?.["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(String(last?.body));
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(JSON.stringify(body.generationConfig.responseSchema)).toContain("contentType");
    expect(limiter.usedToday(flashKey)).toBe(1);
  });

  it("turns 429 into QuotaExceeded with the RetryInfo delay", async () => {
    const err = await call(llm(http("quota.json", 429))).catch((e) => e);
    expect(err).toBeInstanceOf(QuotaExceeded);
    expect((err as QuotaExceeded).retryAt).toEqual(new Date(now.getTime() + 34_000));
    expect(limiter.tryAcquire(flashKey)).toEqual(new Date(now.getTime() + 34_000));
  });

  it("reports a rejected key, a blocked prompt and a missing key", async () => {
    await expect(call(llm(http("invalid_key.json", 400)))).rejects.toBeInstanceOf(InvalidKey);
    await expect(call(llm(http("blocked.json")))).rejects.toBeInstanceOf(ContentBlocked);
    await expect(call(llm(http("ok.json"), null))).rejects.toBeInstanceOf(MissingKey);
    expect(limiter.usedToday(flashKey)).toBe(2);
  });
});

describe("Groq", () => {
  it("turns verbose_json into cues with an ISO language", () => {
    const t = parseGroq({
      language: "Ukrainian",
      segments: [
        { start: 0, end: 1.5, text: " Привіт " },
        { start: 1.5, end: 2, text: "  " },
        { start: 2, end: 3, text: "music", no_speech_prob: 0.95 },
      ],
    });
    expect(t.language).toBe("uk");
    expect(t.cues).toEqual([{ startMs: 0, endMs: 1500, text: "Привіт" }]);
  });
});
