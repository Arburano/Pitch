import type {
  AgentError,
  ContextChip,
  EveningPost,
  ProposalView,
  SendResult,
} from "@study/agent-module";
import type { ReviewPeriod } from "@study/workspace-module";
import { createContext, useContext } from "react";
import { useCommand } from "./data";
import type { NoticeAction } from "./ui";

/** Результат надсилання: відповідь або типізована помилка агента (вона ж — у розмові). */
export type SendOutcome =
  | { ok: true; threadId: string; result: SendResult }
  | { ok: false; threadId: string | null; error: AgentError | null };

export interface AgentUi {
  /** Розмова в правій панелі (ПК) і за замовчуванням на вкладці «Агент». */
  threadId: string | null;
  setThreadId(id: string | null): void;
  /** Агент команди для нової розмови; null — головна Іскра. */
  agentId: string | null;
  setAgentId(id: string | null): void;
  /** Шторка «Команда і файли». */
  openTeam(): void;
  /** Розмови, де зараз чекаємо відповідь → текст надісланого повідомлення. */
  pending: Readonly<Record<string, string>>;
  /** Остання відповідь не вийшла через мережу чи ліміт моделі: Іскра спить до наступної вдалої. */
  asleep: boolean;
  /** Чипи контексту поточного екрана (Сьогодні, проєкт, нотатка). */
  routeChips: ContextChip[];
  /** Надіслати повідомлення; без `threadId` — нова розмова (`title` — її назва). */
  send(opts: {
    threadId: string | null;
    text: string;
    context: ContextChip[];
    title?: string;
    /** Відкрити нову розмову, щойно її створено (ще до відповіді). */
    onThread?(id: string): void;
  }): Promise<SendOutcome>;
  /** Повторити останнє повідомлення після помилки (квота, мережа, ключ). */
  retry(threadId: string): Promise<SendOutcome>;
  /** Відкрити розмову: права панель на ПК або вкладка «Агент». */
  open(threadId: string | null): void;
  /** «Спланувати день» з брифінгу: розмова «План дня» + шаблонний запит. */
  planDay(): Promise<void>;
  /** Повідомлення «час скласти план на завтра» за вечір `date`: створити, якщо ще немає. */
  postEvening(date: string): Promise<EveningPost | null>;
  /** Відкрити вечірній план (тап по сповіщенню). */
  openEvening(date: string): Promise<void>;
  /** «Попросити огляд»: текст агента за період (розмова «Огляди»). */
  askReview(
    r: { period: ReviewPeriod; from: string; to: string },
    range: string,
  ): Promise<SendOutcome>;
  /** «Спланувати тиждень» з огляду: розмова «План тижня». */
  planWeek(from: string, to: string, range: string): Promise<void>;
  /** «Змінити» пропозицію: редактор цілі з заповненими полями. */
  edit(p: ProposalView): void;
  openSettings(): void;
  /** Налаштування → «Модель агента» (W8a). */
  openModels(): void;
  /** Права панель (ПК): розгорнута / згорнута для поточної вкладки. */
  dockOpen: boolean;
  setDockOpen(open: boolean): void;
  /** Показати тост. */
  notice(text: string, action?: NoticeAction): void;
}

const noop = () => {};
const fail = async (): Promise<SendOutcome> => ({ ok: false, threadId: null, error: null });

export const AgentUiContext = createContext<AgentUi>({
  threadId: null,
  setThreadId: noop,
  agentId: null,
  setAgentId: noop,
  openTeam: noop,
  pending: {},
  asleep: false,
  routeChips: [],
  send: fail,
  retry: fail,
  open: noop,
  planDay: async () => {},
  postEvening: async () => null,
  openEvening: async () => {},
  askReview: fail,
  planWeek: async () => {},
  edit: noop,
  openSettings: noop,
  openModels: noop,
  dockOpen: false,
  setDockOpen: noop,
  notice: noop,
});

export const useAgentUi = () => useContext(AgentUiContext);

/** Пропозиції, що чекають рішення (бейдж «Агент», «вхідні», настрій Іскри). */
export function usePendingProposals(): number {
  const q = useCommand<ProposalView[]>("agent.proposal.list", { status: "pending" });
  return q.data?.length ?? 0;
}
