import {
  type AgentCtx,
  AgentError,
  type AgentFiles,
  type AgentLanguage,
  type AgentModelHost,
  agentCommands,
  agentToolRegistry,
  type ComputerCtx,
  type ConnectorCtx,
  type ConnectorHost,
  computerCommands,
  connectorCommands,
  DbProposalStore,
  DEFAULT_POLICY,
  type FileSearchHost,
  type ProposalView,
  suggestMute,
  type ToolPolicy,
  vaultAgentFiles,
} from "@study/agent-module";
import { type AnyCommand, Registry } from "@study/commands";
import { type CounterStore, MemoryCounterStore, type RateLimit, RateLimiter } from "@study/core";
import type { LocalStore } from "@study/db";
import { type NotesCtx, notesCommands } from "@study/notes-module";
import {
  type ChatLlm,
  type ChatModelInfo,
  type ChatReply,
  type ChatRequest,
  DEFAULT_CHAT_MODEL,
  fetchClient,
  findModel,
  GeminiChatLlm,
  GroqChatLlm,
  geminiLimits,
  groqLimits,
  type HttpClient,
  listGeminiModels,
  listGroqModels,
  MissingKey,
  type ModelProvider,
  modelLimiterKey,
  QuotaExceeded,
} from "@study/providers";
import { type WorkspaceCtx, workspaceCommands } from "@study/workspace-module";
import type { FetchFn, SecretKey, SecretsHost } from "../platform";

/** Сховище одного ключа провайдера (Gemini, Groq). */
export interface KeyStore {
  has(): boolean;
  /** Лише в пам'яті (тести, браузер). */
  set(key: string | null): void;
  /** Чи переживає ключ перезапуск (є системне сховище). */
  persistent(): boolean;
  /**
   * Підключити системне сховище й прочитати збережений ключ. Помилка читання — виняток
   * (сховище недоступне); ключ тоді можна ввести, але він житиме лише до закриття.
   */
  attach(host: SecretsHost | null): Promise<void>;
  /**
   * Ввести (`null` — забути) ключ: у пам'яті одразу, у системному сховищі — якщо воно є.
   * Помилка сховища — виняток; ключ у пам'яті вже змінено.
   */
  save(key: string | null): Promise<void>;
  subscribe(listener: () => void): () => void;
  /** Значення — лише для HTTP-заголовка провайдера. */
  read(): string | null;
}

/**
 * Ключ провайдера. Браузерне демо — лише в пам'яті вкладки (не в localStorage, IndexedDB, URL
 * чи консолі). Додаток на пристрої — ще й у системному сховищі ключів (`SecretsHost`, Rust
 * `secrets.rs`): читається на старті, пишеться при «Використати ключ». Ніколи не в SQLite і не
 * в теці нотаток.
 */
function createKeyStore(name: SecretKey): KeyStore {
  let value: string | null = null;
  let host: SecretsHost | null = null;
  const listeners = new Set<() => void>();
  const setKey = (key: string | null) => {
    const k = key?.trim() ?? "";
    value = k ? k : null;
    for (const l of listeners) l();
  };
  return {
    has: () => value !== null,
    set: setKey,
    persistent: () => host !== null,
    read: () => value,
    async attach(h) {
      host = h;
      if (!h) return;
      const saved = await h.get(name);
      if (saved) setKey(saved);
    },
    async save(key) {
      setKey(key);
      if (host) await host.set(name, value);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const geminiKeyStore = createKeyStore("gemini.key");
/** Groq (необов'язково, W8a): інший безкоштовний провайдер за тим самим `ChatLlm`. */
export const groqKeyStore = createKeyStore("groq.key");

const keyStoreOf = (p: ModelProvider) => (p === "groq" ? groqKeyStore : geminiKeyStore);

/**
 * Лічильники запитів за добу квоти — у `localStorage` (не секрет, лише цей пристрій), щоб
 * «сьогодні 37» переживало перезапуск. Немає `localStorage` (тести) — у пам'яті.
 */
function usageCounters(): CounterStore {
  const ls = typeof localStorage === "undefined" ? null : localStorage;
  if (!ls) return new MemoryCounterStore();
  const prefix = "workspace.agent.";
  return {
    read: (k) => Number(ls.getItem(prefix + k) ?? 0) || 0,
    write: (k, v) => {
      try {
        ls.setItem(prefix + k, String(v));
      } catch {
        // Сховище переповнене / заборонене — лічильник лише до закриття.
      }
    },
  };
}

/**
 * Моделі агента на цьому пристрої (W8a): Gemini і (з ключем) Groq через спільний лімітер
 * з ключем на модель; без жодного ключа — демо-модель. Реалізує `AgentModelHost` модуля.
 */
export class HostModels implements AgentModelHost {
  /** Ліміти дописуються, коли модель уперше потрібна (моделі з API — невідомі заздалегідь). */
  private readonly limits: Record<string, RateLimit> = { ...geminiLimits(), ...groqLimits() };
  readonly limiter: RateLimiter;
  private readonly http: HttpClient;
  private readonly blocked = new Map<string, Date>();
  private readonly cache = new Map<string, ChatLlm>();

  constructor(
    readonly demo: ChatLlm | null,
    fetchImpl: FetchFn | null = null,
    private readonly clock: () => Date = () => new Date(),
  ) {
    // `fetchClient` нічого не логує: заголовок із ключем не потрапляє в консоль. У Tauri —
    // plugin-http (scope лише generativelanguage.googleapis.com і api.groq.com), у браузері — fetch.
    this.http = fetchImpl ? fetchClient(fetchImpl) : fetchClient();
    this.limiter = new RateLimiter(this.limits, usageCounters(), clock);
  }

  hasKey(p: ModelProvider): boolean {
    return keyStoreOf(p).has();
  }

  /** Без жодного ключа Gemini-моделі «відповідає» демо. */
  get usesDemo(): boolean {
    return this.demo !== null && !geminiKeyStore.has() && !groqKeyStore.has();
  }

  available(p: ModelProvider): boolean {
    return this.hasKey(p) || (p === "gemini" && this.usesDemo);
  }

  fetchGemini() {
    return listGeminiModels({ http: this.http, apiKey: async () => geminiKeyStore.read() });
  }

  fetchGroq() {
    return listGroqModels({ http: this.http, apiKey: async () => groqKeyStore.read() });
  }

  usage(m: ChatModelInfo): { usedToday: number; blockedUntil: Date | null } {
    const key = modelLimiterKey(m);
    const usedToday = this.limiter.usedToday(key);
    const now = this.clock();
    const blocked = this.blocked.get(m.ref);
    if (blocked && blocked > now) return { usedToday, blockedUntil: blocked };
    if (usedToday >= m.limit.perDay) {
      return { usedToday, blockedUntil: RateLimiter.nextDayStart(now) };
    }
    return { usedToday, blockedUntil: null };
  }

  history(m: ChatModelInfo, days: number) {
    const key = modelLimiterKey(m);
    const now = this.clock();
    return {
      lastMinute: this.limiter.usedLastMinute(key),
      days: Array.from({ length: days }, (_, i) =>
        this.limiter.usedOn(key, new Date(now.getTime() - i * 86_400_000)),
      ),
      resetAt: RateLimiter.nextDayStart(now),
    };
  }

  llm(m: ChatModelInfo): ChatLlm {
    if (!this.hasKey(m.provider)) {
      if (m.provider === "gemini" && this.usesDemo && this.demo) return this.demo;
      const name = m.provider === "groq" ? "Groq" : "Gemini";
      return {
        model: m.ref,
        chat: () => Promise.reject(new MissingKey(`${name} API key is not set`)),
      };
    }
    const cached = this.cache.get(m.ref);
    if (cached) return cached;
    this.limits[modelLimiterKey(m)] ??= m.limit;
    const inner: ChatLlm =
      m.provider === "groq"
        ? new GroqChatLlm({
            http: this.http,
            apiKey: async () => groqKeyStore.read(),
            limiter: this.limiter,
            model: m.id,
            clock: this.clock,
          })
        : new GeminiChatLlm({
            http: this.http,
            apiKey: async () => geminiKeyStore.read(),
            limiter: this.limiter,
            model: { id: m.id, limit: m.limit },
            clock: this.clock,
          });
    const blocked = this.blocked;
    const llm: ChatLlm = {
      model: m.ref,
      async chat(req) {
        try {
          return await inner.chat(req);
        } catch (e) {
          // Квоту вичерпано — рядок моделі в налаштуваннях покаже «до HH:MM».
          if (e instanceof QuotaExceeded) blocked.set(m.ref, e.retryAt);
          throw e;
        }
      },
    };
    this.cache.set(m.ref, llm);
    return llm;
  }
}

/**
 * Модель агента за замовчуванням (`AgentCtx.llm`): глобальна модель чату — Gemini Flash, коли
 * є ключ; інакше демо-модель (`ScriptedChatLlm`) або `MissingKey`, якщо демо не передано.
 */
export class HostLlm implements ChatLlm {
  constructor(readonly models: HostModels) {}

  private get target(): ChatLlm {
    return this.models.llm(findModel([], DEFAULT_CHAT_MODEL) as ChatModelInfo);
  }

  get model(): string {
    return this.target.model;
  }

  get usesDemo(): boolean {
    return this.models.usesDemo;
  }

  chat(req: ChatRequest): Promise<ChatReply> {
    return this.target.chat(req);
  }
}

export type ToolCtx = WorkspaceCtx &
  NotesCtx &
  ConnectorCtx &
  ComputerCtx & { agentFiles?: AgentFiles };

/**
 * Інструменти агента: типова політика без видалення проєкту (і його скасування) — це лише
 * рішення користувача в UI, навіть як пропозиція.
 */
export const AGENT_POLICY: ToolPolicy = {
  allow: DEFAULT_POLICY.allow,
  deny: [...DEFAULT_POLICY.deny, "ws.project.delete", "ws.project.restore"],
};

/** Застосувати змінену користувачем пропозицію (кнопка «Змінити» → редактор → «Зберегти»). */
export const APPLY_EDITED = "agent.proposal.applyEdited";

export interface AgentHost {
  llm: HostLlm;
  models: HostModels;
  run<T>(id: string, input: unknown): Promise<T>;
  /**
   * «Змінити»: виконати команду пропозиції зі зміненим входом як дію користувача й позначити
   * пропозицію застосованою з результатом (`note: "edited"`).
   */
  applyEdited(
    id: string,
    input: unknown,
    runAsUser: (command: string, input: unknown) => Promise<unknown>,
  ): Promise<{ proposal: ProposalView; result: unknown }>;
}

let language: AgentLanguage = "uk";
/** Мова відповідей і текстів помилок агента — мова UI. */
export const setAgentLanguage = (l: AgentLanguage) => {
  language = l;
};

export function createAgentHost(opts: {
  store: LocalStore;
  now(): Date;
  notesCtx(): Promise<NotesCtx>;
  demo: ChatLlm | null;
  /** HTTP для Gemini; `null` / не задано — `globalThis.fetch`. */
  fetch?: FetchFn | null;
  /** Конектори до інших програм (платформа). */
  connectors?: ConnectorHost;
  /** Пошук у файлах комп'ютера через AI Dock (лише ПК). */
  files?: FileSearchHost;
}): AgentHost {
  const { store } = opts;
  const tools = agentToolRegistry<ToolCtx>(
    [
      ...workspaceCommands,
      ...notesCommands,
      ...connectorCommands,
      // Без хоста (телефон) інструмента немає зовсім.
      ...(opts.files ? computerCommands : []),
      suggestMute,
    ] as AnyCommand<ToolCtx>[],
    store,
    opts.now,
  );
  const registry = new Registry(agentCommands as AnyCommand<AgentCtx<ToolCtx>>[]);
  const models = new HostModels(opts.demo, opts.fetch ?? null, opts.now);
  const llm = new HostLlm(models);
  const ctx = async (): Promise<AgentCtx<ToolCtx>> => {
    const notes = await opts.notesCtx();
    return {
      store,
      now: opts.now,
      language,
      llm,
      models,
      tools,
      policy: AGENT_POLICY,
      files: vaultAgentFiles(notes.fs, notes.root),
      toolCtx: {
        store,
        now: opts.now,
        fs: notes.fs,
        root: notes.root,
        agentFiles: vaultAgentFiles(notes.fs, notes.root),
        ...(opts.connectors ? { connectors: opts.connectors } : {}),
        ...(opts.files ? { files: opts.files } : {}),
      },
      // Текст уже без ключів (cleanText модуля); лише для налагодження.
      debug: (m) => console.warn(m),
    };
  };
  return {
    llm,
    models,
    async run<T>(id: string, input: unknown): Promise<T> {
      const r = await registry.invoke(id, input, await ctx(), { caller: "user" });
      if (r.status !== "done") throw new Error(`${id} was not applied`);
      return r.output as T;
    },
    async applyEdited(id, input, runAsUser) {
      const proposals = new DbProposalStore(store);
      const view = await proposals.view(id);
      if (!view) throw new AgentError("not_found", `Proposal ${id} not found`);
      if (view.status !== "pending") {
        throw new AgentError("conflict", `Proposal ${id} is already ${view.status}`);
      }
      const result = await runAsUser(view.command, input);
      await proposals.decide(id, {
        status: "applied",
        decidedAt: opts.now().toISOString(),
        result,
        note: "edited",
      });
      return { proposal: (await proposals.view(id)) ?? view, result };
    },
  };
}
