import { zonedToUtc } from "./dates";
import { WorkspaceError } from "./errors";

/** Найбільший зсув нагадування — 30 днів. */
export const MAX_REMINDER_MINUTES = 30 * 24 * 60;
/** Нагадування задач «на весь день» рахуються від 09:00 місцевого часу. */
export const ALL_DAY_REMINDER_TIME = "09:00";
/** Типові пресети UI (будь-яке інше ціле 0…MAX теж дозволене). */
export const REMINDER_PRESETS = [0, 10, 30, 60, 1440] as const;

/** Перевіряє зсуви (цілі хвилини 0…30 днів), прибирає дублікати, сортує за зростанням. */
export function normalizeReminders(input: readonly number[]): number[] {
  for (const m of input) {
    if (!Number.isInteger(m) || m < 0 || m > MAX_REMINDER_MINUTES) {
      throw new WorkspaceError(
        "invalid",
        `Reminder offset must be a whole number of minutes 0–${MAX_REMINDER_MINUTES}, got ${m}`,
      );
    }
  }
  return [...new Set(input)].sort((a, b) => a - b);
}

/** Розбирає `reminders_json`; битий JSON з іншого пристрою → []. */
export function parseReminders(json: string | null | undefined): number[] {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((m): m is number => Number.isInteger(m) && m >= 0))].sort(
      (a, b) => a - b,
    );
  } catch {
    return [];
  }
}

/** Мінімум полів задачі, потрібний планувальнику сповіщень. */
export interface ReminderSource {
  id: string;
  status: string;
  dueLocalDate: string | null;
  dueLocalTime: string | null;
  timeZone: string | null;
  /** Розібрані зсуви (TaskView) або сирий `reminders_json` (рядок БД). */
  reminders?: readonly number[];
  remindersJson?: string;
  isDeleted?: boolean;
}

export interface ReminderFire {
  taskId: string;
  /** UTC ISO 8601. */
  at: string;
  offsetMinutes: number;
}

const toMs = (v: Date | number | string) =>
  v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v);

/**
 * Нагадування, що спрацьовують у вікні [from, to): для відкритих задач (todo|doing) з датою.
 * Задача з часом — зсув від терміну; «на весь день» — від 09:00 місцевого часу дня терміну.
 * Час рахується з настінних дати/часу й поясу задачі, тож DST враховано. Чиста функція.
 */
export function nextReminders(
  tasks: readonly ReminderSource[],
  from: Date | number | string,
  to: Date | number | string,
): ReminderFire[] {
  const start = toMs(from);
  const end = toMs(to);
  const out: ReminderFire[] = [];
  for (const t of tasks) {
    if (t.isDeleted || (t.status !== "todo" && t.status !== "doing") || !t.dueLocalDate) continue;
    const offsets = t.reminders ? [...t.reminders] : parseReminders(t.remindersJson);
    if (!offsets.length) continue;
    const anchor = zonedToUtc(
      t.dueLocalDate,
      t.dueLocalTime ?? ALL_DAY_REMINDER_TIME,
      t.timeZone ?? "UTC",
    );
    for (const m of offsets) {
      const at = anchor - m * 60_000;
      if (at >= start && at < end) {
        out.push({ taskId: t.id, at: new Date(at).toISOString(), offsetMinutes: m });
      }
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.taskId.localeCompare(b.taskId));
}
