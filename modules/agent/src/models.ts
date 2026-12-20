import { defineCommand, uuidv5 } from "@study/commands";
import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import {
  type ApiModel,
  buildCatalog,
  type ChatModelInfo,
  DEFAULT_BACKGROUND_MODEL,
  DEFAULT_CHAT_MODEL,
  findModel,
  type ModelProvider,
  ProviderError,
} from "@study/providers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AgentError } from "./errors";
import type { AgentCtx, AgentModelHost } from "./types";

/**
 * Вибір моделі агента (docs/workspace/PROACTIVE.md, рішення 25–27). Налаштування — у
 * `ws_setting` (синхронізуються, бо не секрети): `agent.model`, `agent.backgroundModel`,
 * `agent.experimentalModels`, `agent.modelsCache`. Ключі — лише в хості.
 */

/** Простір імен UUIDv5 налаштувань Workspace: той самий ключ на двох пристроях — один рядок. */
export const WS_SETTING_NAMESPACE = "3f6d2a9e-7b41-4c58-9e0a-d1c5b8f27a64";
export const wsSettingId = (key: string) => uuidv5(`ws:set:${key}`, WS_SETTING_NAMESPACE);

/** Скільки живе кеш списку моделей з API. */
export const MODELS_CACHE_TTL_MS = 7 * 24 * 3_600_000;

const apiModel = z.object({ id: z.string().min(1).max(200), label: z.string().max(200) });
const cacheSchema = z.object({
  fetchedAt: z.string(),
  gemini: z.array(apiModel.extend({ class: z.enum(["free", "experimental"]) })).nullable(),
  groq: z.array(apiModel).nullable(),
});
export type ModelsCache = z.output<typeof cacheSchema>;

export interface AgentModelSettings {
  chatModel: string;
  backgroundModel: string;
  experimental: boolean;
  cache: ModelsCache | null;
}

const KEYS = {
  chatModel: "agent.model",
  backgroundModel: "agent.backgroundModel",
  experimental: "agent.experimentalModels",
  cache: "agent.modelsCache",
} as const;
type SettingKey = (typeof KEYS)[keyof typeof KEYS];

type SettingRow = Row<typeof schema.wsSetting>;

async function latestRows(store: LocalStore): Promise<Map<string, SettingRow>> {
  const rows = await createRepository(store, schema.wsSetting).list();
  const out = new Map<string, SettingRow>();
  // Два пристрої могли створити рядок з різними id — береться найновіший rev.
  for (const r of rows) {
    const cur = out.get(r.key);
    if (!cur || r.rev > cur.rev) out.set(r.key, r);
  }
  return out;
}

function parse<T>(row: SettingRow | undefined, s: z.ZodType<T>): T | undefined {
  if (!row) return undefined;
  try {
    const p = s.safeParse(JSON.parse(row.valueJson));
    return p.success ? p.data : undefined;
  } catch {
    // Битий JSON з іншого пристрою — типове значення.
    return undefined;
  }
}

export async function readModelSettings(store: LocalStore): Promise<AgentModelSettings> {
  const rows = await latestRows(store);
  return {
    chatModel: parse(rows.get(KEYS.chatModel), z.string()) ?? DEFAULT_CHAT_MODEL,
    backgroundModel: parse(rows.get(KEYS.backgroundModel), z.string()) ?? DEFAULT_BACKGROUND_MODEL,
    experimental: parse(rows.get(KEYS.experimental), z.boolean()) ?? false,
    cache: parse(rows.get(KEYS.cache), cacheSchema) ?? null,
  };
}

async function writeSetting(store: LocalStore, key: SettingKey, value: unknown): Promise<void> {
  const repo = createRepository(store, schema.wsSetting);
  const json = JSON.stringify(value);
  const existing = (await latestRows(store)).get(key);
  if (existing) {
    if (existing.valueJson !== json) await repo.update(existing.id, { valueJson: json });
    return;
  }
  const id = await wsSettingId(key);
  // Рядок із цим id (навіть м'яко видалений) уже є — новий отримує випадковий id.
  const t = schema.wsSetting;
  const taken = await store.db.select({ id: t.id }).from(t).where(eq(t.id, id)).get();
  await repo.insert({ ...(taken ? {} : { id }), key, valueJson: json });
}

/** Каталог із кешу (без мережі). `experimental` — показати й експериментальні. */
export function catalogOf(cache: ModelsCache | null, experimental: boolean): ChatModelInfo[] {
  return buildCatalog({
    gemini: cache?.gemini ?? null,
    groq: cache?.groq ?? null,
    experimental,
  });
}

/**
 * Модель для розмови: розмова → глобальна → запасна. Невідома / платна / експериментальна при
 * вимкненому перемикачі — пропускається.
 */
export function resolveModel(
  settings: AgentModelSettings,
  threadModel: string | null | undefined,
  kind: "chat" | "background" = "chat",
): ChatModelInfo {
  const catalog = catalogOf(settings.cache, settings.experimental);
  const global = kind === "chat" ? settings.chatModel : settings.backgroundModel;
  const fallback = kind === "chat" ? DEFAULT_CHAT_MODEL : DEFAULT_BACKGROUND_MODEL;
  for (const ref of [threadModel, global, fallback]) {
    if (!ref) continue;
    const m = findModel(catalog, ref);
    if (m && (!m.experimental || settings.experimental)) return m;
  }
  return findModel([], fallback) as ChatModelInfo;
}

/**
 * На що перемкнути, коли квоту `current` вичерпано: безкоштовна не експериментальна модель
 * з ключем, не заблокована й з запасом на сьогодні; спершу того ж провайдера.
 */
export function switchCandidate(
  catalog: readonly ChatModelInfo[],
  current: ChatModelInfo,
  host: AgentModelHost,
  now: Date,
): ChatModelInfo | null {
  const ok = (m: ChatModelInfo) => {
    const can = host.available ? host.available(m.provider) : host.hasKey(m.provider);
    if (m.ref === current.ref || m.experimental || !can) return false;
    const u = host.usage(m);
    return u.usedToday < m.limit.perDay && !(u.blockedUntil && u.blockedUntil > now);
  };
  const same = catalog.filter((m) => m.provider === current.provider && ok(m));
  if (same[0]) return same[0];
  return catalog.find(ok) ?? null;
}

export interface ModelOption extends ChatModelInfo {
  usedToday: number;
  /** Квоту вичерпано / 429 — до цього часу (ISO). */
  blockedUntil: string | null;
  /** Немає ключа провайдера. */
  needsKey: boolean;
}

export interface ModelsList {
  models: ModelOption[];
  chatModel: string;
  backgroundModel: string;
  experimental: boolean;
  /** Звідки список Gemini: щойно з API, з кешу, вбудований. */
  source: "api" | "cache" | "builtin";
  fetchedAt: string | null;
  keys: Record<ModelProvider, boolean>;
  /** Не вдалося оновити (без ключа / мережі): показано кеш або вбудований список. */
  error: { provider: ModelProvider; kind: string } | null;
}

/** Автоматична (не `refresh`) спроба — не частіше, ніж раз на 10 хв на сховище. */
const AUTO_RETRY_MS = 10 * 60_000;
const lastAuto = new WeakMap<LocalStore, number>();

const errKind = (e: unknown) => (e instanceof ProviderError ? e.kind : "internal");

export const modelsList = defineCommand({
  id: "agent.models.list",
  summary:
    "List free agent models (Gemini from the API, cached 7 days; built-in list offline) with limits and today's usage",
  mutates: false,
  input: z.object({
    refresh: z.boolean().default(false).describe("ask the provider APIs again"),
  }),
  run: async (i, ctx: AgentCtx): Promise<ModelsList> => {
    const settings = await readModelSettings(ctx.store);
    const host = ctx.models;
    const now = ctx.now();
    let cache = settings.cache;
    const stale = !cache || now.getTime() - Date.parse(cache.fetchedAt) > MODELS_CACHE_TTL_MS;
    let source: ModelsList["source"] = cache ? "cache" : "builtin";
    let error: ModelsList["error"] = null;
    const autoOk = now.getTime() - (lastAuto.get(ctx.store) ?? -Infinity) >= AUTO_RETRY_MS;
    if (host && (i.refresh || (stale && autoOk)) && host.hasKey("gemini")) {
      if (!i.refresh) lastAuto.set(ctx.store, now.getTime());
      let gemini: ModelsCache["gemini"] = cache?.gemini ?? null;
      let groq: ModelsCache["groq"] = cache?.groq ?? null;
      let fresh = false;
      try {
        gemini = (await host.fetchGemini()).map(({ id, label, class: c }) => ({
          id,
          label,
          class: c,
        }));
        fresh = true;
      } catch (e) {
        error = { provider: "gemini", kind: errKind(e) };
      }
      if (host.hasKey("groq")) {
        try {
          groq = (await host.fetchGroq()).map(({ id, label }: ApiModel) => ({ id, label }));
        } catch (e) {
          error ??= { provider: "groq", kind: errKind(e) };
        }
      }
      if (fresh) {
        cache = { fetchedAt: now.toISOString(), gemini, groq };
        await writeSetting(ctx.store, KEYS.cache, cache);
        source = "api";
      }
    } else if (host && i.refresh && host.hasKey("groq")) {
      try {
        const groq = (await host.fetchGroq()).map(({ id, label }) => ({ id, label }));
        cache = {
          fetchedAt: cache?.fetchedAt ?? now.toISOString(),
          gemini: cache?.gemini ?? null,
          groq,
        };
        await writeSetting(ctx.store, KEYS.cache, cache);
      } catch (e) {
        error = { provider: "groq", kind: errKind(e) };
      }
    } else if (i.refresh) {
      error = { provider: "gemini", kind: "missing_key" };
    }
    const keys = {
      gemini: host?.hasKey("gemini") ?? false,
      groq: host?.hasKey("groq") ?? false,
    };
    const models = catalogOf(cache, settings.experimental).map((m): ModelOption => {
      const u = host?.usage(m) ?? { usedToday: 0, blockedUntil: null };
      const blocked = u.blockedUntil && u.blockedUntil > now ? u.blockedUntil : null;
      return {
        ...m,
        usedToday: u.usedToday,
        blockedUntil: blocked ? blocked.toISOString() : null,
        needsKey: !keys[m.provider],
      };
    });
    return {
      models,
      chatModel: resolveModel(settings, null, "chat").ref,
      backgroundModel: resolveModel(settings, null, "background").ref,
      experimental: settings.experimental,
      source,
      fetchedAt: cache?.fetchedAt ?? null,
      keys,
      error,
    };
  },
});

export const settingsGet = defineCommand({
  id: "agent.settings.get",
  summary: "Read the agent model settings: chat model, background model, experimental models",
  mutates: false,
  input: z.object({}),
  run: async (_i, ctx: AgentCtx) => {
    const s = await readModelSettings(ctx.store);
    return {
      chatModel: resolveModel(s, null, "chat").ref,
      backgroundModel: resolveModel(s, null, "background").ref,
      experimental: s.experimental,
    };
  },
});

/** Посилання на модель, яку можна вибрати зараз; інакше `AgentError("invalid")`. */
function checkRef(settings: AgentModelSettings, ref: string): string {
  const m = findModel(catalogOf(settings.cache, true), ref);
  if (!m) throw new AgentError("invalid", `Model ${ref} is not on the free list`);
  if (m.experimental && !settings.experimental) {
    throw new AgentError(
      "invalid",
      `Model ${ref} is experimental; enable experimental models first`,
    );
  }
  return m.ref;
}

const refInput = z.string().trim().min(1).max(240);

export const settingsSet = defineCommand({
  id: "agent.settings.set",
  summary: "Change the agent chat model, background model or the experimental models switch",
  mutates: true,
  input: z.object({
    chatModel: refInput.optional().describe("`gemini:<id>` or `groq:<id>`"),
    backgroundModel: refInput.optional().describe("model for the morning plan and reviews"),
    experimental: z.boolean().optional().describe("show models outside the free-tier allowlist"),
  }),
  run: async (i, ctx: AgentCtx) => {
    let s = await readModelSettings(ctx.store);
    if (i.experimental !== undefined) {
      await writeSetting(ctx.store, KEYS.experimental, i.experimental);
      s = { ...s, experimental: i.experimental };
    }
    if (i.chatModel !== undefined)
      await writeSetting(ctx.store, KEYS.chatModel, checkRef(s, i.chatModel));
    if (i.backgroundModel !== undefined)
      await writeSetting(ctx.store, KEYS.backgroundModel, checkRef(s, i.backgroundModel));
    s = await readModelSettings(ctx.store);
    return {
      chatModel: resolveModel(s, null, "chat").ref,
      backgroundModel: resolveModel(s, null, "background").ref,
      experimental: s.experimental,
    };
  },
});

export const threadSetModel = defineCommand({
  id: "agent.thread.set-model",
  summary: "Use another free model in one conversation (null — the global chat model)",
  mutates: true,
  input: z.object({
    threadId: z.string().min(1),
    model: refInput.nullable().describe("`gemini:<id>` / `groq:<id>`; null resets"),
  }),
  run: async (i, ctx: AgentCtx) => {
    const threads = createRepository(ctx.store, schema.agentThread);
    const thread = await threads.get(i.threadId);
    if (!thread) throw new AgentError("not_found", `Thread ${i.threadId} not found`);
    const s = await readModelSettings(ctx.store);
    const model = i.model === null ? null : checkRef(s, i.model);
    const updated = await threads.update(thread.id, { model });
    return { thread: updated ?? thread, model: resolveModel(s, model, "chat") };
  },
});

export const modelCommands = [modelsList, settingsGet, settingsSet, threadSetModel];
