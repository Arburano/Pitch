/**
 * Черга дій зі шторки (W7). Kotlin дописує рядки `{id, kind, payload, at}` у файл у приватній
 * теці застосунку; JS читає їх (`drain`), застосовує звичайними командами як користувач і
 * прибирає (`ack`). Id застосованих дій запам'ятовуються, тож збій між «застосовано» і
 * «прибрано з черги» не застосує дію двічі.
 */

import { CHECKIN_KINDS, CHECKIN_MAX_MIN, type CheckinKind, DATE_RE } from "@study/workspace-module";

export type OpenTarget =
  | { target: "today" }
  | { target: "plan" }
  | { target: "timer" }
  | { target: "app" }
  | { target: "task"; id: string }
  | { target: "agent"; id: string }
  /** Вечірній план дня `id` (YYYY-MM-DD). */
  | { target: "evening"; id: string };

export type NotifyAction =
  | { id: string; at: number; kind: "timer.pause" | "timer.resume" | "timer.stop"; entryId: string }
  | { id: string; at: number; kind: "task.complete"; taskId: string }
  | { id: string; at: number; kind: "task.start"; taskId: string; minutes: number }
  | { id: string; at: number; kind: "plan.accept"; date: string }
  | { id: string; at: number; kind: "agent.reply"; threadId: string; text: string }
  | {
      id: string;
      at: number;
      kind: "ask.answer";
      questionId: string;
      optionId: string | null;
      other: string | null;
    }
  | {
      id: string;
      at: number;
      kind: "checkin.add";
      checkin: CheckinKind;
      minutes: number;
      text: string | null;
    }
  | { id: string; at: number; kind: "checkin.clear" }
  | { id: string; at: number; kind: "quick.note" | "quick.task" | "quick.agent"; text: string }
  | { id: string; at: number; kind: "open"; open: OpenTarget };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Один рядок черги → дія; невідомий або битий рядок → null (його прибирають без застосування). */
export function parseQueueLine(line: string): NotifyAction | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  const at = typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : null;
  const p = isObj(raw.payload) ? raw.payload : null;
  if (!id || at === null || !p) return null;
  const kind = raw.kind;
  switch (kind) {
    case "timer.pause":
    case "timer.resume":
    case "timer.stop": {
      const entryId = str(p.entryId);
      return entryId ? { id, at, kind, entryId } : null;
    }
    case "task.complete": {
      const taskId = str(p.taskId);
      return taskId ? { id, at, kind, taskId } : null;
    }
    case "task.start": {
      const taskId = str(p.taskId);
      const minutes = p.minutes;
      return taskId && typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0
        ? { id, at, kind, taskId, minutes }
        : null;
    }
    case "plan.accept": {
      const date = str(p.date);
      return date && DATE_RE.test(date) ? { id, at, kind, date } : null;
    }
    case "agent.reply": {
      const threadId = str(p.threadId);
      const text = str(typeof p.text === "string" ? p.text.trim() : null);
      return threadId && text ? { id, at, kind, threadId, text } : null;
    }
    case "ask.answer": {
      const questionId = str(p.questionId);
      const optionId = str(p.optionId);
      const other = str(typeof p.text === "string" ? p.text.trim() : null);
      return questionId && (optionId || other)
        ? { id, at, kind, questionId, optionId, other }
        : null;
    }
    case "checkin.add": {
      const checkin = CHECKIN_KINDS.find((k) => k === p.kind);
      const minutes = p.minutes;
      const text = str(typeof p.text === "string" ? p.text.trim() : null);
      return checkin &&
        typeof minutes === "number" &&
        Number.isInteger(minutes) &&
        minutes > 0 &&
        minutes <= CHECKIN_MAX_MIN
        ? { id, at, kind, checkin, minutes, text }
        : null;
    }
    case "checkin.clear":
      return { id, at, kind };
    case "quick.note":
    case "quick.task":
    case "quick.agent": {
      const text = str(typeof p.text === "string" ? p.text.trim() : null);
      return text ? { id, at, kind, text } : null;
    }
    case "open": {
      const target = p.target;
      if (target === "today" || target === "plan" || target === "timer" || target === "app") {
        return { id, at, kind, open: { target } };
      }
      const ref = str(p.id);
      if ((target === "task" || target === "agent") && ref) {
        return { id, at, kind, open: { target, id: ref } };
      }
      if (target === "evening" && ref && DATE_RE.test(ref)) {
        return { id, at, kind, open: { target, id: ref } };
      }
      return null;
    }
    default:
      return null;
  }
}

/** Id рядка, навіть якщо сам рядок не розібрався (щоб прибрати його з черги). */
export function lineId(line: string): string | null {
  try {
    const raw: unknown = JSON.parse(line);
    return isObj(raw) ? str(raw.id) : null;
  } catch {
    return null;
  }
}

export interface QueuePlan {
  /** Ще не застосовані дії, за порядком у черзі. */
  todo: NotifyAction[];
  /** Що прибрати з черги одразу: уже застосовані й нерозібрані рядки. */
  drop: string[];
}

export function planQueue(lines: readonly string[], applied: ReadonlySet<string>): QueuePlan {
  const todo: NotifyAction[] = [];
  const drop: string[] = [];
  for (const line of lines) {
    const action = parseQueueLine(line);
    if (!action) {
      const id = lineId(line);
      if (id) drop.push(id);
      continue;
    }
    if (applied.has(action.id)) drop.push(action.id);
    else todo.push(action);
  }
  return { todo, drop };
}

/** Скільки id застосованих дій пам'ятати (черга в Kotlin — до 500 рядків, ack — одразу після). */
export const APPLIED_CAP = 200;

/** Список застосованих id з новим у кінці; найстаріші випадають. */
export function remember(applied: readonly string[], id: string, cap = APPLIED_CAP): string[] {
  const next = applied.filter((x) => x !== id);
  next.push(id);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

type Store = Pick<Storage, "getItem" | "setItem">;

export const APPLIED_KEY = "workspace.notify.applied";

/** Застосовані id у localStorage (не секрет; лише цей пристрій). */
export function appliedStore(storage: Store | null) {
  let memory: string[] = [];
  const read = (): string[] => {
    if (!storage) return memory;
    try {
      const v: unknown = JSON.parse(storage.getItem(APPLIED_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  return {
    has: (id: string) => read().includes(id),
    all: () => new Set(read()),
    add(id: string) {
      const next = remember(read(), id);
      if (storage) storage.setItem(APPLIED_KEY, JSON.stringify(next));
      else memory = next;
    },
  };
}

/** Префікс тимчасового id таймера, запущеного зі шторки. */
export const SHADE_TIMER = "shade:";
export const TIMER_IDS_KEY = "workspace.notify.timerIds";
const TIMER_IDS_CAP = 20;

/** Відповідність `shade:<id>` → id запису; переживає перезапуск між «Почати» і «Стоп». */
export function timerIdStore(storage: Store | null): ApplyDeps["timerIds"] {
  let memory: [string, string][] = [];
  const read = (): [string, string][] => {
    if (!storage) return memory;
    try {
      const v: unknown = JSON.parse(storage.getItem(TIMER_IDS_KEY) ?? "[]");
      return Array.isArray(v)
        ? v.filter(
            (x): x is [string, string] =>
              Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string",
          )
        : [];
    } catch {
      return [];
    }
  };
  return {
    get: (id) => read().find(([k]) => k === id)?.[1] ?? null,
    set(id, entryId) {
      const next = [...read().filter(([k]) => k !== id), [id, entryId] as [string, string]];
      memory = next.slice(-TIMER_IDS_CAP);
      storage?.setItem(TIMER_IDS_KEY, JSON.stringify(memory));
    },
  };
}

/** Чим застосувати дію — реалізує міст сповіщень у застосунку (тести — фейк). */
export interface ApplyDeps {
  /** Команда `ws.*` як користувач з «зараз» = час дії в шторці. */
  mutateAt(at: number, id: string, input: unknown): Promise<unknown>;
  /** Команда як користувач (нотатки, швидке додавання). */
  mutate(id: string, input: unknown): Promise<unknown>;
  /** Id запису активного таймера (`ws.timer.current`), null — немає. */
  currentTimerId(): Promise<string | null>;
  /**
   * «Почати» зі шторки: помодоро на задачу з «зараз» = `at`. Повертає id запису таймера або
   * null, якщо задача вже закрита. Таймер на цій задачі вже йде — повертає його id.
   */
  startTask(at: number, taskId: string, minutes: number): Promise<string | null>;
  /**
   * Kotlin показує таймер одразу, ще не знаючи id запису, — під `shade:<id рядка черги>`.
   * Тут запам'ятовується, який це запис, щоб «Пауза» / «Стоп» з тієї ж черги влучили в нього.
   */
  timerIds: { get(id: string): string | null; set(id: string, entryId: string): void };
  /** Повідомлення агенту; `threadId: null` — нова розмова. */
  sendAgent(threadId: string | null, text: string): Promise<void>;
  /** Відповідь на питання агента з «зараз» = `at` (термін питання — на момент натискання). */
  answer(
    at: number,
    input: { questionId: string; optionIds: string[]; other?: string },
  ): Promise<void>;
  /** Нова нотатка у «Вхідні» з тексту. */
  noteInput(text: string): unknown;
  open(target: OpenTarget): void;
}

/** Межі команд: довший текст зі шторки обрізається, а не губиться. */
const OTHER_MAX = 2000;
const CHECKIN_TEXT_MAX = 200;

export type ApplyResult = "applied" | "skipped";

/**
 * Застосовує одну дію. Таймерні дії — лише до того самого запису (інакше `skipped`):
 * таймер могли зупинити в застосунку чи на іншому пристрої. Помилки команд пробиваються
 * назовні — що з ними робити, вирішує виклик (`isFinalError`).
 */
export async function applyAction(a: NotifyAction, deps: ApplyDeps): Promise<ApplyResult> {
  switch (a.kind) {
    case "timer.pause":
    case "timer.resume":
    case "timer.stop": {
      const entryId = a.entryId.startsWith(SHADE_TIMER) ? deps.timerIds.get(a.entryId) : a.entryId;
      if (!entryId || (await deps.currentTimerId()) !== entryId) return "skipped";
      const command = `ws.${a.kind}`;
      await deps.mutateAt(a.at, command, {});
      return "applied";
    }
    case "task.complete":
      await deps.mutateAt(a.at, "ws.task.complete", { id: a.taskId });
      return "applied";
    case "task.start": {
      const entryId = await deps.startTask(a.at, a.taskId, a.minutes);
      if (!entryId) return "skipped";
      deps.timerIds.set(`${SHADE_TIMER}${a.id}`, entryId);
      return "applied";
    }
    case "plan.accept":
      await deps.mutateAt(a.at, "ws.day.accept", { date: a.date });
      return "applied";
    case "agent.reply":
      await deps.sendAgent(a.threadId, a.text);
      return "applied";
    case "ask.answer":
      await deps.answer(a.at, {
        questionId: a.questionId,
        optionIds: a.optionId ? [a.optionId] : [],
        ...(a.other ? { other: a.other.slice(0, OTHER_MAX) } : {}),
      });
      return "applied";
    case "checkin.add":
      await deps.mutateAt(a.at, "ws.checkin.add", {
        kind: a.checkin,
        minutes: a.minutes,
        ...(a.text ? { text: a.text.slice(0, CHECKIN_TEXT_MAX) } : {}),
        source: "notification",
      });
      return "applied";
    case "checkin.clear":
      await deps.mutateAt(a.at, "ws.checkin.clear", { source: "notification" });
      return "applied";
    case "quick.agent":
      await deps.sendAgent(null, a.text);
      return "applied";
    case "quick.note":
      await deps.mutate("notes.create", deps.noteInput(a.text));
      return "applied";
    case "quick.task":
      await deps.mutate("ws.task.quick", { text: a.text });
      return "applied";
    case "open":
      deps.open(a.open);
      return "applied";
  }
}
