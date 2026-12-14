import {
  type AgentCtx,
  AgentError,
  type AgentLanguage,
  agentCommands,
  agentToolRegistry,
  DbProposalStore,
  type ProposalView,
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

/**
 * Ключ Gemini — лише в пам'яті вкладки (браузерне демо): не в localStorage, IndexedDB, URL
 * чи консолі. Додаток на пристрої (W6) зберігатиме його в системному сховищі ключів.
 */
let geminiKey: string | null = null;
const keyListeners = new Set<() => void>();

export const geminiKeyStore = {
  has: (): boolean => geminiKey !== null,
  set(key: string | null) {
    const k = key?.trim() ?? "";
    geminiKey = k ? k : null;
    for (const l of keyListeners) l();
  },
  subscribe(listener: () => void): () => void {
    keyListeners.add(listener);
    return () => keyListeners.delete(listener);
  },
};

/**
 * Модель агента: Gemini, коли користувач увів ключ; інакше демо-модель (лише mock-платформа)
 * або `MissingKey` («Додайте ключ Gemini в налаштуваннях»).
 */
export class HostLlm implements ChatLlm {
  private readonly gemini: GeminiChatLlm;

  constructor(private readonly demo: ChatLlm | null) {
    this.gemini = new GeminiChatLlm({
      // `fetchClient` нічого не логує: заголовок із ключем не потрапляє в консоль.
      http: fetchClient(),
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
}): AgentHost {
  const { store } = opts;
  const tools = agentToolRegistry<ToolCtx>(
    [...workspaceCommands, ...notesCommands] as AnyCommand<ToolCtx>[],
    store,
    opts.now,
  );
  const registry = new Registry(agentCommands as AnyCommand<AgentCtx<ToolCtx>>[]);
  const llm = new HostLlm(opts.demo);
  const ctx = async (): Promise<AgentCtx<ToolCtx>> => {
    const notes = await opts.notesCtx();
    return {
      store,
      now: opts.now,
      language,
      llm,
      tools,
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
