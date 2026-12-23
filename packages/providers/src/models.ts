import type { RateLimit } from "@study/core";
import { BadResponse, InvalidKey, MissingKey, NetworkError, QuotaExceeded } from "./errors";
import { type HttpClient, jsonOf } from "./http";
import { GEMINI_BASE, GEMINI_MODELS, type KeySource } from "./llm";

/**
 * Каталог моделей чату агента (docs/workspace/PROACTIVE.md, рішення 25–27). Лише безкоштовні
 * тарифи: платних моделей немає в жодному списку, білінг ніде не вмикається.
 */

export type ModelProvider = "gemini" | "groq";

/** Підказка в рядку моделі (текст — у UI). */
export type ModelHint = "default" | "fast" | "tools-weaker" | "unknown-limits";

export interface ChatModelInfo {
  /** Посилання, яке зберігається в налаштуваннях і `agent_thread.model`: `<provider>:<id>`. */
  ref: string;
  provider: ModelProvider;
  /** Id моделі в API провайдера. */
  id: string;
  /** Назва продукту (не перекладається). */
  label: string;
  /** Ліміти безкоштовного тарифу; для експериментальних — обережна оцінка. */
  limit: RateLimit;
  /** Поза allowlist безкоштовного тарифу: показується лише з перемикачем «Експериментальні». */
  experimental: boolean;
  hint: ModelHint;
}

/** Модель зі списку провайдера (до класифікації). */
export interface ApiModel {
  id: string;
  label: string;
}

export const modelRef = (provider: ModelProvider, id: string) => `${provider}:${id}`;

/** `gemini:<id>` / `groq:<id>`; голий `gemini-…` (старі записи) — Gemini. Інше — `null`. */
export function parseModelRef(ref: string): { provider: ModelProvider; id: string } | null {
  const m = /^(gemini|groq):(.+)$/.exec(ref.trim());
  if (m) return { provider: m[1] as ModelProvider, id: m[2] as string };
  if (/^gemini-[\w.-]+$/.test(ref.trim())) return { provider: "gemini", id: ref.trim() };
  return null;
}

export const DEFAULT_CHAT_MODEL = modelRef("gemini", GEMINI_MODELS.flash.id);
export const DEFAULT_BACKGROUND_MODEL = modelRef("gemini", GEMINI_MODELS.flashLite.id);

// ── Gemini ───────────────────────────────────────────────────────────────

/** Не для чату або не на безкоштовному тарифі — не показуються ніколи. */
const GEMINI_EXCLUDED =
  /(^|[-.])(pro|image|tts|live|embedding|audio|native|aqa|imagen|veo|computer-use|robotics)([-.]|$)/;
/** Allowlist безкоштовного тарифу: `gemini-*-flash*`, `gemini-*-flash-lite*`, псевдоніми `*-latest`. */
const GEMINI_FREE =
  /^gemini-(\d+(\.\d+)?-)?flash(-lite)?(-latest|-preview[\w.-]*|-\d{3}|-\d{2}-\d{4})?$/;

/** Обережна оцінка для моделей поза allowlist (ліміти невідомі). */
const UNKNOWN_LIMIT: RateLimit = { perMinute: 5, perDay: 100 };

export type GeminiClass = "free" | "experimental" | null;

/**
 * Чи можна показати модель з `GET v1beta/models`: лише з `generateContent`; виключені
 * (`-pro`, `-image`, `-tts`, `-live`, `embedding`, …) — `null`; allowlist — `free`; інші —
 * `experimental`.
 */
export function classifyGeminiModel(id: string, methods: readonly string[]): GeminiClass {
  if (!methods.includes("generateContent")) return null;
  if (!/^(gemini|gemma)-/.test(id)) return null;
  if (GEMINI_EXCLUDED.test(id)) return null;
  return GEMINI_FREE.test(id) ? "free" : "experimental";
}

/** Ліміти безкоштовного тарифу Gemini за id (грудень 2026). */
export function geminiModelLimit(id: string): RateLimit {
  for (const m of Object.values(GEMINI_MODELS)) if (m.id === id) return m.limit;
  if (!GEMINI_FREE.test(id)) return UNKNOWN_LIMIT;
  if (id.includes("flash-lite")) return GEMINI_MODELS.flashLite.limit;
  return GEMINI_MODELS.flash.limit;
}

const GEMINI_LABELS: Record<string, string> = {
  [GEMINI_MODELS.flash.id]: "Gemini Flash",
  [GEMINI_MODELS.flashLite.id]: "Gemini Flash-Lite",
};

function geminiInfo(m: ApiModel, experimental: boolean): ChatModelInfo {
  return {
    ref: modelRef("gemini", m.id),
    provider: "gemini",
    id: m.id,
    label: GEMINI_LABELS[m.id] ?? m.label ?? m.id,
    limit: geminiModelLimit(m.id),
    experimental,
    hint: experimental ? "unknown-limits" : m.id.includes("flash-lite") ? "fast" : "default",
  };
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function listError(provider: string, status: number, body: unknown) {
  const err = obj(obj(body).error);
  const message = typeof err.message === "string" ? err.message : `HTTP ${status}`;
  if (status === 401 || status === 403) return new InvalidKey(`${provider}: ${message}`);
  if (status === 429)
    return new QuotaExceeded(`${provider}: ${message}`, new Date(Date.now() + 60_000));
  if (status >= 500) return new NetworkError(`${provider}: ${message}`);
  return new BadResponse(`${provider}: ${message}`);
}

/**
 * Моделі Gemini, які можна показати (з `generateContent`, без виключених). Список не
 * витрачає квоту `generateContent`, тож лімітер не потрібен. Кидає `ProviderError`.
 */
export async function listGeminiModels(opts: {
  http: HttpClient;
  apiKey: KeySource;
}): Promise<Array<ApiModel & { class: "free" | "experimental" }>> {
  const key = await opts.apiKey();
  if (!key) throw new MissingKey("Gemini API key is not set");
  const out: Array<ApiModel & { class: "free" | "experimental" }> = [];
  let page = "";
  for (let i = 0; i < 5; i++) {
    const res = await opts.http.request({
      method: "GET",
      url: `${GEMINI_BASE}/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
      headers: { "x-goog-api-key": key },
      timeoutMs: 20_000,
    });
    const body = jsonOf(res);
    if (res.status !== 200) throw listError("Gemini", res.status, body);
    const models = obj(body).models;
    if (!Array.isArray(models)) throw new BadResponse("Gemini: no models in the list");
    for (const raw of models) {
      const m = obj(raw);
      const name = typeof m.name === "string" ? m.name.replace(/^models\//, "") : "";
      const methods = Array.isArray(m.supportedGenerationMethods)
        ? m.supportedGenerationMethods.filter((x): x is string => typeof x === "string")
        : [];
      const cls = name ? classifyGeminiModel(name, methods) : null;
      if (!cls) continue;
      const label = typeof m.displayName === "string" && m.displayName ? m.displayName : name;
      out.push({ id: name, label, class: cls });
    }
    const next = obj(body).nextPageToken;
    if (typeof next !== "string" || !next) break;
    page = next;
  }
  return out;
}

// ── Groq ─────────────────────────────────────────────────────────────────

export const GROQ_BASE = "https://api.groq.com/openai/v1";

/**
 * Моделі Groq безкоштовного тарифу, перевірені на виклик інструментів (грудень 2026). Список з
 * API лише перетинається з цим: нова модель Groq сама в список не потрапляє.
 */
export const GROQ_MODELS: ReadonlyArray<{ id: string; label: string; limit: RateLimit }> = [
  {
    id: "llama-3.3-70b-versatile",
    label: "Groq · Llama 3.3 70B",
    limit: { perMinute: 30, perDay: 1000 },
  },
  {
    id: "openai/gpt-oss-120b",
    label: "Groq · GPT-OSS 120B",
    limit: { perMinute: 30, perDay: 1000 },
  },
  {
    id: "llama-3.1-8b-instant",
    label: "Groq · Llama 3.1 8B",
    limit: { perMinute: 30, perDay: 14_400 },
  },
];

export const groqLimiterKey = (id: string) => `groq.${id}`;

function groqInfo(id: string): ChatModelInfo | null {
  const known = GROQ_MODELS.find((m) => m.id === id);
  if (!known) return null;
  return {
    ref: modelRef("groq", id),
    provider: "groq",
    id,
    label: known.label,
    limit: known.limit,
    experimental: false,
    hint: "tools-weaker",
  };
}

/** Моделі Groq з `GET /openai/v1/models`, що є в `GROQ_MODELS` і активні. Кидає `ProviderError`. */
export async function listGroqModels(opts: {
  http: HttpClient;
  apiKey: KeySource;
}): Promise<ApiModel[]> {
  const key = await opts.apiKey();
  if (!key) throw new MissingKey("Groq API key is not set");
  const res = await opts.http.request({
    method: "GET",
    url: `${GROQ_BASE}/models`,
    headers: { Authorization: `Bearer ${key}` },
    timeoutMs: 20_000,
  });
  const body = jsonOf(res);
  if (res.status !== 200) throw listError("Groq", res.status, body);
  const data = obj(body).data;
  if (!Array.isArray(data)) throw new BadResponse("Groq: no models in the list");
  const out: ApiModel[] = [];
  for (const raw of data) {
    const m = obj(raw);
    if (typeof m.id !== "string" || m.active === false) continue;
    const known = GROQ_MODELS.find((k) => k.id === m.id);
    if (known) out.push({ id: known.id, label: known.label });
  }
  return out;
}

// ── Каталог ──────────────────────────────────────────────────────────────

/** Вбудований запасний список (немає мережі / ключа). */
export const BUILTIN_CHAT_MODELS: readonly ChatModelInfo[] = [
  geminiInfo({ id: GEMINI_MODELS.flash.id, label: "Gemini Flash" }, false),
  geminiInfo({ id: GEMINI_MODELS.flashLite.id, label: "Gemini Flash-Lite" }, false),
  ...GROQ_MODELS.map((m) => groqInfo(m.id) as ChatModelInfo),
];

/**
 * Каталог для вибору. `gemini` / `groq` — списки з API (`null` — немає, тоді вбудовані).
 * Псевдоніми `*-latest` з вбудованого списку лишаються завжди (вони типові). Експериментальні —
 * лише з `experimental: true`. Порядок: вбудовані, потім інші Gemini за id, потім Groq.
 */
export function buildCatalog(opts: {
  gemini: ReadonlyArray<ApiModel & { class: "free" | "experimental" }> | null;
  groq: readonly ApiModel[] | null;
  experimental: boolean;
}): ChatModelInfo[] {
  const out = new Map<string, ChatModelInfo>();
  for (const m of BUILTIN_CHAT_MODELS) if (m.provider === "gemini") out.set(m.ref, m);
  const gemini = [...(opts.gemini ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  for (const m of gemini) {
    if (m.class === "experimental" && !opts.experimental) continue;
    const ref = modelRef("gemini", m.id);
    if (!out.has(ref)) out.set(ref, geminiInfo(m, m.class === "experimental"));
  }
  const groqIds = opts.groq ? opts.groq.map((m) => m.id) : GROQ_MODELS.map((m) => m.id);
  for (const id of groqIds) {
    const info = groqInfo(id);
    if (info) out.set(info.ref, info);
  }
  return [...out.values()];
}

/** Модель за посиланням: з каталогу, інакше вбудована, інакше `null` (невідома / платна). */
export function findModel(catalog: readonly ChatModelInfo[], ref: string): ChatModelInfo | null {
  const parsed = parseModelRef(ref);
  if (!parsed) return null;
  const canonical = modelRef(parsed.provider, parsed.id);
  return (
    catalog.find((m) => m.ref === canonical) ??
    BUILTIN_CHAT_MODELS.find((m) => m.ref === canonical) ??
    null
  );
}

/** Ключ лімітера моделі (ліміти не змішуються між моделями). */
export const modelLimiterKey = (m: Pick<ChatModelInfo, "provider" | "id">) =>
  m.provider === "gemini" ? `gemini.${m.id}` : groqLimiterKey(m.id);
