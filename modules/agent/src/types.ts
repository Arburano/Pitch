import type { Registry } from "@study/commands";
import type { LocalStore } from "@study/db";
import type { ChatLlm } from "@study/providers";
import { z } from "zod";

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
      error?: string;
      refs?: TraceRef[];
    }
  | { kind: "limit"; label: string }
  | { kind: "error"; code: string; label: string; retryAt?: string };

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
  allow: ["ws.", "notes."],
  // Швидке додавання — лише з UI (агент: ws.task.parse → ws.task.add); rebuild — службове;
  // видалення/відновлення проєкту — лише дія користувача, навіть як пропозиція.
  deny: ["ws.task.quick", "notes.rebuild", "ws.project.delete", "ws.project.restore"],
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
  llm: ChatLlm;
  /** Реєстр модулів (ws.*, notes.*, …) з `DbProposalStore`, щоб пропозиції зберігались у БД. */
  tools: Registry<C>;
  toolCtx: C;
  policy?: ToolPolicy;
  limits?: Partial<AgentLimits>;
  /** Журнал налагодження (сирі тексти невідомих помилок, вже без ключів); типово — нікуди. */
  debug?: (message: string) => void;
}
