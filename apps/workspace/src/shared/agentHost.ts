import {
  type AgentCtx,
  AgentError,
  type AgentLanguage,
  agentCommands,
  agentToolRegistry,
  DbProposalStore,
  DEFAULT_POLICY,
  type ProposalView,
  type ToolPolicy,
} from "@study/agent-module";
import { type AnyCommand, Registry } from "@study/commands";
import { RateLimiter } from "@study/core";
import type { LocalStore } from "@study/db";
import { type NotesCtx, notesCommands } from "@study/notes-module";
import {
  type ChatLlm,
  type ChatReply,
  type ChatRequest,
  fetchClient,
  GeminiChatLlm,
  geminiLimits,
  MissingKey,
} from "@study/providers";
import { type WorkspaceCtx, workspaceCommands } from "@study/workspace-module";
import type { FetchFn, SecretsHost } from "../platform";

/**
 * Ключ Gemini. Браузерне демо — лише в пам'яті вкладки (не в localStorage, IndexedDB, URL чи
 * консолі). Додаток на пристрої — ще й у системному сховищі ключів (`SecretsHost`, Rust
 * `secrets.rs`): читається на старті, пишеться при «Використати ключ». Ніколи не в SQLite і не
 * в теці нотаток.
 */
let geminiKey: string | null = null;
let keyHost: SecretsHost | null = null;
const keyListeners = new Set<() => void>();

const setKey = (key: string | null) => {
  const k = key?.trim() ?? "";
  geminiKey = k ? k : null;
  for (const l of keyListeners) l();
};

export const geminiKeyStore = {
  has: (): boolean => geminiKey !== null,
  /** Лише в пам'яті (тести, браузер). */
  set: setKey,
  /** Чи переживає ключ перезапуск (є системне сховище). */
  persistent: (): boolean => keyHost !== null,
  /**
   * Підключити системне сховище й прочитати збережений ключ. Помилка читання — виняток
   * (сховище недоступне); ключ тоді можна ввести, але він житиме лише до закриття.
   */
  async attach(host: SecretsHost | null): Promise<void> {
    keyHost = host;
    if (!host) return;
    const saved = await host.get("gemini.key");
    if (saved) setKey(saved);
  },
  /**
   * Ввести (`null` — забути) ключ: у пам'яті одразу, у системному сховищі — якщо воно є.
   * Помилка сховища — виняток; ключ у пам'яті вже змінено.
   */
  async save(key: string | null): Promise<void> {
    setKey(key);
    if (keyHost) await keyHost.set("gemini.key", geminiKey);
  },
  subscribe(listener: () => void): () => void {
    keyListeners.add(listener);
    return () => keyListeners.delete(listener);
  },
};

/**
 * Модель агента: Gemini, коли користувач увів ключ; інакше демо-модель (`ScriptedChatLlm`)
 * або `MissingKey` («Додайте ключ Gemini в налаштуваннях»), якщо демо не передано.
 */
export class HostLlm implements ChatLlm {
  private readonly gemini: GeminiChatLlm;

  constructor(
    private readonly demo: ChatLlm | null,
    fetchImpl: FetchFn | null = null,
  ) {
    this.gemini = new GeminiChatLlm({
      // `fetchClient` нічого не логує: заголовок із ключем не потрапляє в консоль.
      // У Tauri — plugin-http (scope лише generativelanguage.googleapis.com), у браузері — fetch.
      http: fetchImpl ? fetchClient(fetchImpl) : fetchClient(),
      apiKey: async () => geminiKey,
      limiter: new RateLimiter(geminiLimits()),
    });
  }

  get model(): string {
    return geminiKey || !this.demo ? this.gemini.model : this.demo.model;
  }

  get usesDemo(): boolean {
    return !geminiKey && this.demo !== null;
  }

  chat(req: ChatRequest): Promise<ChatReply> {
    if (geminiKey) return this.gemini.chat(req);
    if (this.demo) return this.demo.chat(req);
    return Promise.reject(new MissingKey("Gemini API key is not set"));
  }
}

export type ToolCtx = WorkspaceCtx & NotesCtx;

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
}): AgentHost {
  const { store } = opts;
  const tools = agentToolRegistry<ToolCtx>(
    [...workspaceCommands, ...notesCommands] as AnyCommand<ToolCtx>[],
    store,
    opts.now,
  );
  const registry = new Registry(agentCommands as AnyCommand<AgentCtx<ToolCtx>>[]);
  const llm = new HostLlm(opts.demo, opts.fetch ?? null);
  const ctx = async (): Promise<AgentCtx<ToolCtx>> => {
    const notes = await opts.notesCtx();
    return {
      store,
      now: opts.now,
      language,
      llm,
      tools,
      policy: AGENT_POLICY,
      toolCtx: { store, now: opts.now, fs: notes.fs, root: notes.root },
      // Текст уже без ключів (cleanText модуля); лише для налагодження.
      debug: (m) => console.warn(m),
    };
  };
  return {
    llm,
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
