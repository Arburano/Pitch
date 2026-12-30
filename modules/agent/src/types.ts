import type { Registry } from "@study/commands";
import type { LocalStore } from "@study/db";
import type { ApiModel, ChatLlm, ChatModelInfo, ModelProvider } from "@study/providers";
import { z } from "zod";
import type { AgentFiles } from "./files";

export type AgentLanguage = "uk" | "en";

export const CHIP_KINDS = ["today", "project", "note", "app"] as const;

/** Чип контексту над полем вводу: «Сьогодні», проєкт, нотатка, інший додаток. */
export const chipSchema = z.object({
  kind: z.enum(CHIP_KINDS),
  ref: z.string().max(500).default("").describe("project id, note path or app name; '' for today"),
  title: z.string().max(300).optional().describe("label shown on the chip"),
});
export type ContextChip = z.output<typeof chipSchema>;

/** Посилання з рядка активності (чипи «Знайшов 3 нотатки» → відкрити нотатку). */
export interface TraceRef {
  kind: "note" | "task" | "project";
  ref: string;
  title: string;
}

/**
 * Агент сам почав складати план на завтра (вечірнє повідомлення): UI малює під ним картку
 * задач. `done` — позначка, що план за вечір `date` уже складено.
 */
export interface EveningTrace {
  kind: "evening";
  /** Вечір якого дня (YYYY-MM-DD). */
  date: string;
  label: string;
  /** Що було в картці — для моделі, якщо користувач відповість текстом. */
  context?: string;
  done?: boolean;
}

/**
 * Рядок активності під відповіддю. `label` — готовий текст мовою розмови; UI може
 * будувати власний за `command`/`count`/`status`.
 */
export type TraceEntry =
  | {
      kind: "tool";
      command: string;
      status: "done" | "proposed" | "error" | "refused";
      label: string;
      count?: number;
      proposalId?: string;
      /** `agent.ask`: id рядка agent_question. */
      questionId?: string;
      error?: string;
      refs?: TraceRef[];
    }
  | { kind: "limit"; label: string }
  | EveningTrace
  | {
      kind: "error";
      code: string;
      label: string;
      retryAt?: string;
      /** Модель, на якій сталася помилка (`gemini:<id>`). */
      model?: string;
      /** Квоту вичерпано — безкоштовна модель, на яку можна перемкнути розмову. */
      switchTo?: { ref: string; label: string };
    };

export interface AgentLimits {
  /** Скільки разів модель може попросити інструменти за одну відповідь. */
  maxRounds: number;
  /** Усього викликів інструментів за відповідь. */
  maxToolCalls: number;
  /** Розмір результату інструмента в промпті (символів JSON), далі — обрізано з позначкою. */
  maxResultChars: number;
  /** Скільки останніх повідомлень розмови йде в промпт. */
  maxHistoryMessages: number;
  maxHistoryChars: number;
  /** Довжина повідомлення користувача. */
  maxInputChars: number;
}

export const DEFAULT_LIMITS: AgentLimits = {
  maxRounds: 6,
  maxToolCalls: 12,
  maxResultChars: 8000,
  maxHistoryMessages: 20,
  maxHistoryChars: 24_000,
  maxInputChars: 8000,
};

/**
 * Які команди реєстру агент бачить як інструменти. Елемент — точний id або префікс з крапкою
 * (`"ws."`). `agent.*` не видно ніколи. Команди, що ходять у мережу, додаються лише явно.
 */
export interface ToolPolicy {
  allow: string[];
  deny: string[];
}

export const DEFAULT_POLICY: ToolPolicy = {
  allow: ["ws.", "notes.", "connectors.", "suggest.", "files."],
  // Швидке додавання — лише з UI (агент: ws.task.parse → ws.task.add); rebuild — службове;
  // видалення/відновлення проєкту — лише дія користувача, навіть як пропозиція.
  deny: [
    "ws.task.quick",
    "notes.rebuild",
    "ws.project.delete",
    "ws.project.restore",
    // План дня: налаштування, прийняття й підсумок — дії користувача, агент їх не пропонує.
    "ws.day.setup",
    "ws.day.accept",
    "ws.day.summary",
    // Склад дня цілком обирає користувач у вечірній картці; агент пропонує ws.day.move по задачі.
    "ws.day.compose",
    // Спільні налаштування змінює лише власник у «Налаштуваннях».
    "ws.settings.",
    // Дзеркало Задачі.md — службове: імпорт/відновлення з файлів запускає лише користувач.
    "ws.mirror.import",
    "ws.mirror.rebuild",
    // Використання застосунків — приватне: агент бачить лише те, що віддає ws.day.report (W8j).
    "ws.usage.",
    // Гроші не йдуть у модель: рядок Finance у «Сьогодні» — лише для екрана.
    "ws.finance.",
    // Що блокувати на власному телефоні, вирішує лише власник (W8k).
    "ws.focus.",
    // «Чим я зайнятий» каже лише власник; агент читає ws.day.presence.
    "ws.checkin.",
  ],
};

/** Контекст команд `agent.*`. `C` — контекст модулів, які агент викликає як інструменти. */
export interface AgentCtx<C = unknown> {
  /** Історія й пропозиції агента (синхронізовані таблиці). */
  store: LocalStore;
  now(): Date;
  /** IANA-пояс для дати в системному промпті; типово — пояс пристрою. */
  timeZone?: string;
  /** Мова за замовчуванням (мова UI); агент відповідає мовою користувача. */
  language?: AgentLanguage;
  /** Файли агента (`Agent/` у теці нотаток): душа, пам'ять, журнал. Немає — без них. */
  files?: AgentFiles;
  /** Пауза між повторами запиту; тести передають миттєву. */
  sleep?: (ms: number) => Promise<void>;
  /** Модель за замовчуванням (коли немає `models` — завжди вона). */
  llm: ChatLlm;
  /** Вибір моделі (W8a): каталог, ключі, лімітер хоста. Немає — лише `llm`. */
  models?: AgentModelHost;
  /** Реєстр модулів (ws.*, notes.*, …) з `DbProposalStore`, щоб пропозиції зберігались у БД. */
  tools: Registry<C>;
  toolCtx: C;
  policy?: ToolPolicy;
  limits?: Partial<AgentLimits>;
  /** Журнал налагодження (сирі тексти невідомих помилок, вже без ключів); типово — нікуди. */
  debug?: (message: string) => void;
}

/**
 * Те, що хост дає для вибору моделі (W8a): ключі живуть у хості (системне сховище або пам'ять
 * вкладки), модуль бачить лише «є / немає». Списки з API кидають `ProviderError`.
 */
export interface AgentModelHost {
  hasKey(provider: ModelProvider): boolean;
  /** Чи відповість модель цього провайдера зараз (ключ або демо-модель); типово — `hasKey`. */
  available?(provider: ModelProvider): boolean;
  /** `GET v1beta/models`, уже відфільтрований allowlist-ом (`listGeminiModels`). */
  fetchGemini(): Promise<Array<ApiModel & { class: "free" | "experimental" }>>;
  /** `GET /openai/v1/models` ∩ `GROQ_MODELS` (`listGroqModels`). */
  fetchGroq(): Promise<ApiModel[]>;
  /** `ChatLlm` для моделі; `model` відповіді пишеться в `agent_message.model`. */
  llm(model: ChatModelInfo): ChatLlm;
  /** Запити сьогодні й блокування після 429 (лімітер хоста, ключ на модель). */
  usage(model: ChatModelInfo): { usedToday: number; blockedUntil: Date | null };
  /** Запити за хвилину й за останні доби (новіші першими) і час скидання добового ліміту. */
  history?(
    model: ChatModelInfo,
    days: number,
  ): { lastMinute: number; days: number[]; resetAt: Date };
}
