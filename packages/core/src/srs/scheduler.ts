import { DefaultScheduler } from "ts-fsrs";

/** Відповідь: 1 — забув, 2 — важко, 3 — згадав, 4 — легко (оцінки FSRS). */
export type Grade = 1 | 2 | 3 | 4;
export const GRADES = [1, 2, 3, 4] as const satisfies readonly Grade[];

/** Поля розкладу картки — ті самі, що колонки `srs_card`. Час — мс UTC. */
export interface SrsState {
  due: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  /** 0 — нова, 1 — вчиться, 2 — на повторенні, 3 — вчиться знову. */
  state: number;
  lastReview: number | null;
  learningSteps: number;
}

const DAY = 86_400_000;
/** `state` 3 (вчиться знову) для планувальника — теж «learning». */
const STATUS = ["new", "learning", "review", "learning"] as const;

let scheduler: ReturnType<typeof create> | undefined;
/** FSRS-6 зі стандартними вагами: 90% згадування, повтор через 1 і 10 хв у день знайомства. */
const create = () =>
  DefaultScheduler({
    version: "FSRS-6",
    desiredRetention: 0.9,
    learningSteps: ["1m", "10m"],
    relearningSteps: ["10m"],
    enableFuzz: false,
    maximumInterval: 3650,
  });
const get = () => {
  scheduler ??= create();
  return scheduler;
};

export function newSrsState(now: number): SrsState {
  return {
    due: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: null,
    learningSteps: 0,
  };
}

const toCard = (s: SrsState) => ({
  cardId: "0",
  stability: s.stability,
  difficulty: s.difficulty,
  state: s.state as 0 | 1 | 2 | 3,
  scheduleStatus: STATUS[s.state] ?? "new",
  dueAt: new Date(s.due),
  lastReviewAt: s.lastReview === null ? null : new Date(s.lastReview),
  reps: s.reps,
  lapses: s.lapses,
  scheduledDays: s.scheduledDays,
  learningStep: s.learningSteps,
});

/** Новий розклад картки після відповіді. */
export async function gradeCard(state: SrsState, grade: Grade, now: number): Promise<SrsState> {
  const { card } = (await get()).review({ card: toCard(state), grade, now: new Date(now) });
  return {
    due: card.dueAt.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays:
      state.lastReview === null ? 0 : Math.max(0, Math.floor((now - state.lastReview) / DAY)),
    scheduledDays: Math.round(card.scheduledDays),
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: now,
    learningSteps: card.learningStep,
  };
}

/** Через скільки мс картка повернеться за кожної відповіді. */
export async function previewCard(state: SrsState, now: number): Promise<Record<Grade, number>> {
  const out = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const grade of GRADES) out[grade] = (await gradeCard(state, grade, now)).due - now;
  return out;
}

/** Ймовірність згадати зараз, 0..1; null — картку ще не повторювали. */
export async function recallNow(state: SrsState, now: number): Promise<number | null> {
  if (state.lastReview === null || state.stability <= 0) return null;
  const s = await get();
  return s.model.forgettingCurve(
    { stability: state.stability, difficulty: state.difficulty },
    Math.max(0, (now - state.lastReview) / DAY),
  );
}

export type IntervalUnit = "minutes" | "hours" | "days" | "months" | "years";

/** Проміжок для підпису на кнопці: 10 хв, 3 дні, 2 місяці. */
export function describeInterval(ms: number): { unit: IntervalUnit; value: number } {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return { unit: "minutes", value: minutes };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { unit: "hours", value: hours };
  const days = Math.round(ms / DAY);
  if (days < 30) return { unit: "days", value: Math.max(1, days) };
  if (days < 365) return { unit: "months", value: Math.round(days / 30) };
  return { unit: "years", value: Math.round((days / 365) * 10) / 10 };
}
