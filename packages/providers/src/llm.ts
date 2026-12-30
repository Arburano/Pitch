import type { RateLimit, RateLimiter } from "@study/core";
import {
  BadResponse,
  ContentBlocked,
  InvalidKey,
  MissingKey,
  NetworkError,
  type ProviderError,
  QuotaExceeded,
} from "./errors";
import { type HttpClient, jsonOf } from "./http";

/** Генерація тексту (Gemini Flash; Mistral як запасний — пізніше). Кидає `ProviderError`. */
export interface Llm {
  /** Id моделі, записується поруч зі згенерованими даними. */
  readonly model: string;
  /** JSON-об'єкт за `schema` (OpenAPI-підмножина з типами у верхньому регістрі, як `responseSchema` Gemini). */
  generateJson(req: {
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
  }): Promise<Record<string, unknown>>;
}

/** Ключ провайдера з системного сховища (`platform/secrets`); читається на кожен виклик. */
export type KeySource = () => Promise<string | null | undefined>;

/** Моделі Gemini на безкоштовному тарифі (грудень 2026, docs/providers.md). */
export const GEMINI_MODELS = {
  flash: { id: "gemini-flash-latest", limit: { perMinute: 10, perDay: 250 } },
  flashLite: { id: "gemini-flash-lite-latest", limit: { perMinute: 15, perDay: 1000 } },
} as const satisfies Record<string, { id: string; limit: RateLimit }>;

/** Модель Gemini з лімітами безкоштовного тарифу (вбудована або з `GET v1beta/models`). */
export interface GeminiModel {
  readonly id: string;
  readonly limit: RateLimit;
}

export const geminiLimiterKey = (m: GeminiModel) => `gemini.${m.id}`;

export const geminiLimits = (): Record<string, RateLimit> =>
  Object.fromEntries(Object.values(GEMINI_MODELS).map((m) => [geminiLimiterKey(m), m.limit]));

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** `Llm` на Gemini `generateContent` зі структурованим виводом. */
export class GeminiLlm implements Llm {
  constructor(
    private readonly opts: {
      http: HttpClient;
      apiKey: KeySource;
      limiter: RateLimiter;
      model?: GeminiModel;
      clock?: () => Date;
    },
  ) {}

  private get gemini(): GeminiModel {
    return this.opts.model ?? GEMINI_MODELS.flash;
  }

  get model(): string {
    return this.gemini.id;
  }

  async generateJson(req: { system: string; prompt: string; schema: Record<string, unknown> }) {
    const key = await this.opts.apiKey();
    if (!key) throw new MissingKey("Gemini API key is not set");
    const limiterKey = geminiLimiterKey(this.gemini);
    const wait = this.opts.limiter.tryAcquire(limiterKey);
    if (wait) throw new QuotaExceeded("Gemini free-tier budget used up", wait);

    const res = await this.opts.http.request({
      method: "POST",
      url: `${GEMINI_BASE}/models/${this.gemini.id}:generateContent`,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
          responseSchema: req.schema,
        },
      }),
      timeoutMs: 90_000,
    });
    const body = obj(jsonOf(res));
    if (res.status !== 200) {
      const now = (this.opts.clock ?? (() => new Date()))();
      throw geminiError(res.status, body, this.opts.limiter, limiterKey, now);
    }
    return parseGemini(body);
  }
}

/**
 * Відповідь Gemini з помилкою → типізована `ProviderError`. 429 блокує ключ лімітера до
 * `RetryInfo.retryDelay` (або до кінця тихоокеанської доби для денної квоти, або на хвилину).
 */
export function geminiError(
  status: number,
  body: Record<string, unknown>,
  limiter: RateLimiter,
  limiterKey: string,
  now: Date,
): ProviderError {
  const error = obj(body.error);
  const message = typeof error.message === "string" ? error.message : `HTTP ${status}`;
  const reason = JSON.stringify(error);
  if (status === 429) {
    const at = geminiRetryAt(error, message, now);
    limiter.blockUntil(limiterKey, at);
    return new QuotaExceeded(message, at);
  }
  if (
    status === 401 ||
    status === 403 ||
    reason.includes("API_KEY_INVALID") ||
    reason.includes("API key not valid")
  ) {
    return new InvalidKey(message);
  }
  // 404 — модель прибрали чи її не віддають: така ж недоступність, як 5xx.
  if (status >= 500 || status === 404) return new NetworkError(message);
  return new BadResponse(message);
}

function geminiRetryAt(error: Record<string, unknown>, message: string, now: Date): Date {
  for (const d of Array.isArray(error.details) ? error.details : []) {
    const delay = obj(d).retryDelay;
    if (typeof delay === "string") {
      const secs = Number.parseFloat(delay.replace("s", ""));
      if (!Number.isNaN(secs)) return new Date(now.getTime() + Math.ceil(secs * 1000));
    }
  }
  if (message.toLowerCase().includes("per day")) {
    const shifted = new Date(now.getTime() - 8 * 3_600_000);
    return new Date(
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) +
        8 * 3_600_000,
    );
  }
  return new Date(now.getTime() + 60_000);
}

export function parseGemini(body: Record<string, unknown>): Record<string, unknown> {
  const blockReason = obj(body.promptFeedback).blockReason;
  if (blockReason != null) throw new ContentBlocked(String(blockReason));
  const candidates = Array.isArray(body.candidates) ? body.candidates : [];
  if (candidates.length === 0) throw new BadResponse("No candidates");
  const candidate = obj(candidates[0]);
  const finish = candidate.finishReason;
  if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT")
    throw new ContentBlocked(String(finish));
  const parts = Array.isArray(obj(candidate.content).parts)
    ? (obj(candidate.content).parts as unknown[])
    : [];
  const text = parts
    .map((p) => obj(p).text)
    .filter((t): t is string => typeof t === "string")
    .join("");
  try {
    const decoded: unknown = JSON.parse(text);
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded))
      return decoded as Record<string, unknown>;
  } catch {
    // далі BadResponse
  }
  throw new BadResponse(`Not a JSON object (finishReason: ${String(finish)})`);
}
