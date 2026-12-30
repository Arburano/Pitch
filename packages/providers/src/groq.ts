import type { RateLimiter } from "@study/core";
import type { ChatLlm, ChatReply, ChatRequest, ChatToolCall } from "./chat";
import {
  BadResponse,
  ContentBlocked,
  InvalidKey,
  MissingKey,
  NetworkError,
  type ProviderError,
  QuotaExceeded,
} from "./errors";
import { GEMINI_TOOL_NAME, geminiToolName } from "./geminiSchema";
import { type HttpClient, type HttpResponse, jsonOf } from "./http";
import type { KeySource } from "./llm";
import { GROQ_BASE, GROQ_MODELS, groqLimiterKey } from "./models";

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** `GROQ_MODELS` як ліміти для `RateLimiter`. */
export const groqLimits = () =>
  Object.fromEntries(GROQ_MODELS.map((m) => [groqLimiterKey(m.id), m.limit]));

/**
 * `ChatLlm` на Groq (OpenAI-сумісний `chat/completions` з `tools`). Лише моделі з `GROQ_MODELS`
 * (безкоштовний тариф, перевірені на виклик інструментів). Ключ — з системного сховища
 * (`groq.key`), у логи не потрапляє. Кидає `ProviderError`.
 */
export class GroqChatLlm implements ChatLlm {
  constructor(
    private readonly opts: {
      http: HttpClient;
      apiKey: KeySource;
      limiter: RateLimiter;
      model: string;
      clock?: () => Date;
      temperature?: number;
    },
  ) {
    if (!GROQ_MODELS.some((m) => m.id === opts.model)) {
      throw new BadResponse(`Groq model ${opts.model} is not on the free-tier list`);
    }
  }

  get model(): string {
    return this.opts.model;
  }

  async chat(req: ChatRequest): Promise<ChatReply> {
    const key = await this.opts.apiKey();
    if (!key) throw new MissingKey("Groq API key is not set");
    const limiterKey = groqLimiterKey(this.opts.model);
    const wait = this.opts.limiter.tryAcquire(limiterKey);
    if (wait) throw new QuotaExceeded("Groq free-tier budget used up", wait);

    const { body, names } = groqChatBody(req, this.opts.model, this.opts.temperature ?? 0.3);
    const res = await this.opts.http.request({
      method: "POST",
      url: `${GROQ_BASE}/chat/completions`,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs: 90_000,
    });
    const json = obj(jsonOf(res));
    if (res.status !== 200) {
      const now = (this.opts.clock ?? (() => new Date()))();
      throw groqError(res, json, this.opts.limiter, limiterKey, now);
    }
    return parseGroqChat(json, names);
  }
}

/** Схема параметрів для OpenAI-сумісного API: та сама JSON Schema без `$schema`. */
function toOpenAiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const { $schema: _drop, ...rest } = schema;
  return Object.keys(obj(rest.properties)).length > 0 || rest.type
    ? rest
    : { type: "object", properties: {} };
}

/** Тіло запиту `chat/completions`; `names` — ім'я для API → ім'я інструмента викликача. */
export function groqChatBody(
  req: ChatRequest,
  model: string,
  temperature = 0.3,
): { body: Record<string, unknown>; names: Map<string, string> } {
  const names = new Map<string, string>();
  const toApi = new Map<string, string>();
  const tools = req.tools.map((t) => {
    // Ті самі обмеження імені, що й у Gemini: `^[A-Za-z_][A-Za-z0-9_]{0,63}$`.
    const name = geminiToolName(t.name);
    if (!GEMINI_TOOL_NAME.test(name) || names.has(name)) {
      throw new BadResponse(`Tool name ${t.name} cannot be sent to Groq`);
    }
    names.set(name, t.name);
    toApi.set(t.name, name);
    return {
      type: "function",
      function: { name, description: t.description, parameters: toOpenAiSchema(t.parameters) },
    };
  });
  const nameOf = (n: string) => toApi.get(n) ?? geminiToolName(n);

  const messages: Record<string, unknown>[] = [{ role: "system", content: req.system }];
  for (const turn of req.turns) {
    if (turn.role === "user") messages.push({ role: "user", content: turn.text });
    else if (turn.role === "assistant") {
      const calls = turn.toolCalls ?? [];
      messages.push({
        role: "assistant",
        content: turn.text || (calls.length > 0 ? null : ""),
        ...(calls.length > 0
          ? {
              tool_calls: calls.map((c) => ({
                id: c.id,
                type: "function",
                function: { name: nameOf(c.name), arguments: JSON.stringify(c.args) },
              })),
            }
          : {}),
      });
    } else {
      for (const r of turn.results) {
        messages.push({ role: "tool", tool_call_id: r.callId, content: JSON.stringify(r.output) });
      }
    }
  }

  return {
    names,
    body: {
      model,
      messages,
      ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
      temperature,
    },
  };
}

export function parseGroqChat(
  body: Record<string, unknown>,
  names: Map<string, string> = new Map(),
): ChatReply {
  const choices = Array.isArray(body.choices) ? body.choices : [];
  if (choices.length === 0) throw new BadResponse("No choices");
  const choice = obj(choices[0]);
  if (choice.finish_reason === "content_filter") throw new ContentBlocked("content_filter");
  const message = obj(choice.message);
  const text = typeof message.content === "string" ? message.content : "";
  const toolCalls: ChatToolCall[] = [];
  const raw = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const c of raw) {
    const call = obj(c);
    const fn = obj(call.function);
    if (typeof fn.name !== "string") continue;
    let args: Record<string, unknown> = {};
    if (typeof fn.arguments === "string" && fn.arguments.trim()) {
      try {
        args = obj(JSON.parse(fn.arguments));
      } catch {
        throw new BadResponse("Malformed function call");
      }
    } else args = obj(fn.arguments);
    toolCalls.push({
      id: typeof call.id === "string" && call.id ? call.id : `call-${toolCalls.length}`,
      name: names.get(fn.name) ?? fn.name,
      args,
    });
  }
  if (!text && toolCalls.length === 0 && choice.finish_reason !== "stop")
    throw new BadResponse(`Empty reply (finish_reason: ${String(choice.finish_reason)})`);
  return { text: text.trim(), toolCalls };
}

/** `2m59.56s` / `7.66s` / `120ms` → мс. */
function parseDuration(v: string): number | null {
  let total = 0;
  let matched = false;
  for (const m of v.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    matched = true;
    const n = Number.parseFloat(m[1] as string);
    const unit = m[2];
    total += unit === "h" ? n * 3_600_000 : unit === "m" ? n * 60_000 : unit === "s" ? n * 1000 : n;
  }
  return matched ? Math.ceil(total) : null;
}

/**
 * Відповідь Groq з помилкою → `ProviderError`. 429 блокує ключ лімітера до `retry-after`
 * (секунди) або `x-ratelimit-reset-requests`, інакше — на хвилину.
 */
export function groqError(
  res: HttpResponse,
  body: Record<string, unknown>,
  limiter: RateLimiter,
  limiterKey: string,
  now: Date,
): ProviderError {
  const error = obj(body.error);
  const message = typeof error.message === "string" ? error.message : `HTTP ${res.status}`;
  if (res.status === 429) {
    const after = Number.parseFloat(res.header("retry-after") ?? "");
    const reset = parseDuration(res.header("x-ratelimit-reset-requests") ?? "");
    const ms = !Number.isNaN(after) ? Math.ceil(after * 1000) : (reset ?? 60_000);
    const at = new Date(now.getTime() + ms);
    limiter.blockUntil(limiterKey, at);
    return new QuotaExceeded(message, at);
  }
  if (res.status === 401 || res.status === 403 || error.code === "invalid_api_key") {
    return new InvalidKey(message);
  }
  // 404 — модель прибрали чи її не віддають: така ж недоступність, як 5xx.
  if (res.status >= 500 || res.status === 404) return new NetworkError(message);
  return new BadResponse(message);
}
