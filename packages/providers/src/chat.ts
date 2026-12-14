import type { RateLimiter } from "@study/core";
import { BadResponse, ContentBlocked, MissingKey, QuotaExceeded } from "./errors";
import { GEMINI_TOOL_NAME, geminiToolName, toGeminiSchema } from "./geminiSchema";
import { type HttpClient, jsonOf } from "./http";
import {
  GEMINI_BASE,
  GEMINI_MODELS,
  type GeminiModel,
  geminiError,
  geminiLimiterKey,
  type KeySource,
} from "./llm";

/**
 * Чат із викликом інструментів (function calling) для агента. Реалізації: `GeminiChatLlm`
 * (безкоштовний тариф) і `ScriptedChatLlm` (тести, браузерне демо). Кидає `ProviderError`.
 */
export interface ChatLlm {
  readonly model: string;
  chat(req: ChatRequest): Promise<ChatReply>;
}

export interface ChatTool {
  /** Ім'я, яке бачить модель; реалізація може його нормалізувати, але повертає саме його. */
  name: string;
  description: string;
  /** JSON Schema параметрів (`inputJsonSchema` команди); перетворення — справа реалізації. */
  parameters: Record<string, unknown>;
}

export interface ChatToolCall {
  /** Id виклику (від провайдера або згенерований), щоб зіставити з результатом. */
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Непрозорий підпис думок Gemini 3 — треба повернути разом з викликом у наступному запиті. */
  signature?: string;
}

export interface ChatToolResult {
  callId: string;
  name: string;
  /** Об'єкт-результат для моделі (вже обгорнутий і обрізаний викликачем). */
  output: Record<string, unknown>;
}

export type ChatTurn =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; toolCalls?: ChatToolCall[] }
  | { role: "tool"; results: ChatToolResult[] };

export interface ChatRequest {
  system: string;
  turns: ChatTurn[];
  tools: ChatTool[];
}

export interface ChatReply {
  text: string;
  toolCalls: ChatToolCall[];
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** `ChatLlm` на Gemini `generateContent` з `functionDeclarations`; лише моделі безкоштовного тарифу. */
export class GeminiChatLlm implements ChatLlm {
  constructor(
    private readonly opts: {
      http: HttpClient;
      apiKey: KeySource;
      limiter: RateLimiter;
      model?: GeminiModel;
      clock?: () => Date;
      temperature?: number;
    },
  ) {}

  private get gemini(): GeminiModel {
    return this.opts.model ?? GEMINI_MODELS.flash;
  }

  get model(): string {
    return this.gemini.id;
  }

  async chat(req: ChatRequest): Promise<ChatReply> {
    const key = await this.opts.apiKey();
    if (!key) throw new MissingKey("Gemini API key is not set");
    const limiterKey = geminiLimiterKey(this.gemini);
    const wait = this.opts.limiter.tryAcquire(limiterKey);
    if (wait) throw new QuotaExceeded("Gemini free-tier budget used up", wait);

    const { body, names } = geminiChatBody(req, this.opts.temperature ?? 0.3);
    const res = await this.opts.http.request({
      method: "POST",
      url: `${GEMINI_BASE}/models/${this.gemini.id}:generateContent`,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs: 90_000,
    });
    const json = obj(jsonOf(res));
    if (res.status !== 200) {
      const now = (this.opts.clock ?? (() => new Date()))();
      throw geminiError(res.status, json, this.opts.limiter, limiterKey, now);
    }
    return parseGeminiChat(json, names);
  }
}

/**
 * Тіло запиту Gemini для чату. `names` — ім'я для Gemini → ім'я інструмента викликача
 * (щоб повернути виклик під тим іменем, яке дав викликач).
 */
export function geminiChatBody(
  req: ChatRequest,
  temperature = 0.3,
): { body: Record<string, unknown>; names: Map<string, string> } {
  const names = new Map<string, string>();
  const toGemini = new Map<string, string>();
  const declarations = req.tools.map((t) => {
    const name = geminiToolName(t.name);
    if (!GEMINI_TOOL_NAME.test(name) || names.has(name)) {
      throw new BadResponse(`Tool name ${t.name} cannot be sent to Gemini`);
    }
    names.set(name, t.name);
    toGemini.set(t.name, name);
    const params = toGeminiSchema(t.parameters);
    const hasParams = Object.keys(obj(params.properties)).length > 0;
    return {
      name,
      description: t.description,
      ...(hasParams ? { parameters: params } : {}),
    };
  });
  const nameOf = (n: string) => toGemini.get(n) ?? geminiToolName(n);

  const contents = req.turns.map((turn) => {
    if (turn.role === "user") return { role: "user", parts: [{ text: turn.text }] };
    if (turn.role === "assistant") {
      const parts: Record<string, unknown>[] = [];
      if (turn.text) parts.push({ text: turn.text });
      for (const c of turn.toolCalls ?? []) {
        parts.push({
          functionCall: {
            name: nameOf(c.name),
            args: c.args,
            ...(isProviderId(c.id) ? { id: c.id } : {}),
          },
          ...(c.signature ? { thoughtSignature: c.signature } : {}),
        });
      }
      return { role: "model", parts: parts.length > 0 ? parts : [{ text: "" }] };
    }
    return {
      role: "user",
      parts: turn.results.map((r) => ({
        functionResponse: {
          name: nameOf(r.name),
          ...(isProviderId(r.callId) ? { id: r.callId } : {}),
          response: r.output,
        },
      })),
    };
  });

  return {
    names,
    body: {
      systemInstruction: { parts: [{ text: req.system }] },
      contents,
      ...(declarations.length > 0
        ? {
            tools: [{ functionDeclarations: declarations }],
            toolConfig: { functionCallingConfig: { mode: "AUTO" } },
          }
        : {}),
      generationConfig: { temperature },
    },
  };
}

/** Власні id викликів (`call-<n>`) Gemini не відправляємо — лише ті, що прийшли від нього. */
const LOCAL_ID = /^call-\d+$/;
const isProviderId = (id: string) => !!id && !LOCAL_ID.test(id);

export function parseGeminiChat(
  body: Record<string, unknown>,
  names: Map<string, string> = new Map(),
): ChatReply {
  const blockReason = obj(body.promptFeedback).blockReason;
  if (blockReason != null) throw new ContentBlocked(String(blockReason));
  const candidates = Array.isArray(body.candidates) ? body.candidates : [];
  if (candidates.length === 0) throw new BadResponse("No candidates");
  const candidate = obj(candidates[0]);
  const finish = candidate.finishReason;
  if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT" || finish === "BLOCKLIST")
    throw new ContentBlocked(String(finish));
  if (finish === "MALFORMED_FUNCTION_CALL") throw new BadResponse("Malformed function call");
  const parts = Array.isArray(obj(candidate.content).parts)
    ? (obj(candidate.content).parts as unknown[]).map(obj)
    : [];
  let text = "";
  const toolCalls: ChatToolCall[] = [];
  for (const p of parts) {
    if (p.thought === true) continue; // підсумки міркувань — не відповідь
    if (typeof p.text === "string") text += p.text;
    const fc = obj(p.functionCall);
    if (typeof fc.name === "string") {
      toolCalls.push({
        id: typeof fc.id === "string" && fc.id ? fc.id : `call-${toolCalls.length}`,
        name: names.get(fc.name) ?? fc.name,
        args: obj(fc.args),
        ...(typeof p.thoughtSignature === "string" ? { signature: p.thoughtSignature } : {}),
      });
    }
  }
  if (!text && toolCalls.length === 0 && finish !== "STOP")
    throw new BadResponse(`Empty reply (finishReason: ${String(finish)})`);
  return { text: text.trim(), toolCalls };
}

export type ChatStep = ChatReply | ((req: ChatRequest) => ChatReply | Promise<ChatReply>);

/**
 * Відповіді за сценарієм: крок за кроком, незалежно від того, що прийшло в запиті (тести,
 * браузерне демо). Кожен запит зберігається в `requests`. Сценарій вичерпано — `fallback`
 * або `BadResponse`.
 */
export class ScriptedChatLlm implements ChatLlm {
  readonly requests: ChatRequest[] = [];
  private index = 0;

  constructor(
    private readonly steps: ChatStep[],
    private readonly opts: {
      model?: string;
      fallback?: (req: ChatRequest) => ChatReply | Promise<ChatReply>;
    } = {},
  ) {}

  get model(): string {
    return this.opts.model ?? "scripted";
  }

  get remaining(): number {
    return this.steps.length - this.index;
  }

  async chat(req: ChatRequest): Promise<ChatReply> {
    this.requests.push(structuredClone(req));
    const step = this.steps[this.index];
    if (step === undefined) {
      if (this.opts.fallback) return this.opts.fallback(req);
      throw new BadResponse("Scripted conversation is over");
    }
    this.index++;
    const reply = typeof step === "function" ? await step(req) : step;
    return { text: reply.text, toolCalls: reply.toolCalls.map((c) => ({ ...c })) };
  }
}
