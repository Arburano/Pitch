import type { Message, Thread } from "@study/agent-module";
import {
  addDays,
  elapsedMs,
  localDateOf,
  nextReminders,
  type TaskView,
  type TimerView,
  type TodayResult,
} from "@study/workspace-module";
import type { Locale, TFunction } from "../i18n";
import type {
  AgentNote,
  NotifyLabels,
  ReminderNote,
  TimerNote,
  TodayNote,
} from "../platform/notify";
import { dayMonth } from "./format";

/** Рядків у розгорнутому сповіщенні «Сьогодні» (решта — «ще N»). */
export const TODAY_LINES = 6;
/** На скільки вперед планувати нагадування (AlarmManager; оновлюється при кожному відкритті). */
export const REMINDER_DAYS = 14;
/** Найбільше будильників нагадувань за раз. */
export const MAX_REMINDERS = 200;
/** Повідомлень розмови в шторці. */
export const AGENT_MESSAGES = 6;
const TEXT_MAX = 500;

const clip = (s: string, max = TEXT_MAX) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** «Задача · Проєкт» (що є); null — ні задачі, ні проєкту. */
export function timerTitle(view: Pick<TimerView, "taskTitle" | "projectName">): string | null {
  const parts = [view.taskTitle, view.projectName].filter((x): x is string => Boolean(x));
  return parts.length ? parts.join(" · ") : null;
}

/** Активний таймер → сповіщення; `null` — таймера немає (сповіщення прибирається). */
export function timerNote(
  view: TimerView | null,
  nowMs: number,
  fallbackTitle: string,
): TimerNote | null {
  if (!view) return null;
  const e = view.entry;
  return {
    entryId: e.id,
    title: timerTitle(view) ?? fallbackTitle,
    plannedMs: e.kind === "pomodoro" && e.plannedMinutes ? e.plannedMinutes * 60_000 : null,
    // З полів запису на момент `nowMs`, а не `view.elapsedMs` (пораховано під час читання).
    elapsedMs: elapsedMs(e, nowMs),
    at: nowMs,
    paused: view.state === "paused",
  };
}

export interface Chronometer {
  elapsedMs: number;
  paused: boolean;
  /** Системний годинник рахує вниз (помодоро до кінця плану). */
  countDown: boolean;
  /** `Notification.when`: кінець помодоро або момент, від якого рахує секундомір. */
  whenMs: number;
  /** Коли спрацює будильник кінця помодоро; null — не потрібен. */
  endAtMs: number | null;
}

/**
 * Годинник шторки на момент `nowMs` — двійник `Clock.of` у Kotlin (plugins/lifeos-notify,
 * NotifyStore.kt): секундомір і перевищене помодоро рахують угору від `now − elapsed`,
 * помодоро — вниз до `now + (planned − elapsed)`, пауза — без годинника.
 */
export function chronometer(note: TimerNote, nowMs: number): Chronometer {
  const elapsed = note.paused ? note.elapsedMs : note.elapsedMs + Math.max(0, nowMs - note.at);
  const running = note.plannedMs !== null && !note.paused && elapsed < note.plannedMs;
  const endAt = running && note.plannedMs !== null ? nowMs + (note.plannedMs - elapsed) : null;
  return {
    elapsedMs: elapsed,
    paused: note.paused,
    countDown: running,
    whenMs: endAt ?? nowMs - elapsed,
    endAtMs: endAt,
  };
}

/**
 * Після дії в шторці Kotlin оновлює сповіщення сам (оптимістично); двійник цієї логіки —
 * `NotifyReceiver.timer`. Пауза фіксує минуле, продовження — лише новий `at`.
 */
export function applyTimerAction(
  note: TimerNote,
  kind: "pause" | "resume" | "stop",
  nowMs: number,
): TimerNote | null {
  if (kind === "stop") return null;
  const c = chronometer(note, nowMs);
  return { ...note, elapsedMs: c.elapsedMs, at: nowMs, paused: kind === "pause" };
}

/** Задачі на сьогодні → підсумок; `null` — нічого відкритого (сповіщення прибирається). */
export function todayNote(r: TodayResult, t: TFunction): TodayNote | null {
  const open = [...r.overdue, ...r.today];
  if (open.length === 0) return null;
  const line = (x: TaskView, overdue: boolean) => {
    const title = clip(x.title, 120);
    if (overdue) return t("notify.todayOverdue", { title });
    return x.dueLocalTime ? `${x.dueLocalTime} ${title}` : title;
  };
  const items = [
    ...r.overdue.map((x) => ({ taskId: x.id, text: line(x, true) })),
    ...r.today.map((x) => ({ taskId: x.id, text: line(x, false) })),
  ].slice(0, TODAY_LINES);
  return { count: open.length, items };
}

/** Нагадування на [now, now + REMINDER_DAYS) з назвою задачі й терміном відносно дня спрацювання. */
export function reminderNotes(
  tasks: readonly TaskView[],
  nowMs: number,
  t: TFunction,
  locale: Locale,
  timeZone: string,
): ReminderNote[] {
  const fires = nextReminders(tasks, nowMs, nowMs + REMINDER_DAYS * 86_400_000).slice(
    0,
    MAX_REMINDERS,
  );
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const out: ReminderNote[] = [];
  for (const f of fires) {
    const task = byId.get(f.taskId);
    const due = task?.dueLocalDate;
    if (!task || !due) continue;
    const at = Date.parse(f.at);
    const fireDay = localDateOf(at, timeZone);
    const day =
      due === fireDay
        ? t("date.today")
        : due === addDays(fireDay, 1)
          ? t("date.tomorrow")
          : dayMonth(due, locale);
    out.push({
      id: `${f.taskId}:${at}`,
      taskId: f.taskId,
      at,
      title: clip(task.title, 120),
      text: task.dueLocalTime ? `${day} · ${task.dueLocalTime}` : day,
    });
  }
  return out;
}

/** Останні повідомлення розмови для MessagingStyle (без службових `tool`). */
export function agentNote(
  thread: Thread,
  messages: readonly Message[],
  fallbackTitle: string,
): AgentNote {
  return {
    threadId: thread.id,
    title: thread.title || fallbackTitle,
    messages: messages
      .filter((m) => (m.role === "user" || m.role === "assistant") && m.text.trim())
      .slice(-AGENT_MESSAGES)
      .map((m) => ({ text: clip(m.text.trim()), user: m.role === "user", at: m.createdAt })),
  };
}

/** Підписи для Kotlin мовою UI (ключі — `Labels` у NotifyStore.kt). */
export function notifyLabels(t: TFunction): NotifyLabels {
  return {
    channelTimer: t("notify.ch.timer"),
    channelTimerEnd: t("notify.ch.timerEnd"),
    channelToday: t("notify.ch.today"),
    channelAgent: t("notify.ch.agent"),
    channelQuick: t("notify.ch.quick"),
    channelReminders: t("notify.ch.reminders"),
    timerNone: t("timer.title"),
    timerPomodoro: t("timer.pomodoro"),
    timerStopwatch: t("timer.stopwatch"),
    timerPaused: t("notify.timerPaused"),
    timerOverrun: t("notify.timerOverrun"),
    timerEndTitle: t("notify.timerEndTitle"),
    timerEndText: t("notify.timerEndText"),
    pause: t("timer.pause"),
    resume: t("timer.resume"),
    stop: t("timer.stop"),
    todayTitle: t("notify.todayTitle"),
    todayMore: t("notify.todayMore"),
    done: t("notify.done"),
    snooze: t("notify.snooze"),
    agentName: t("notify.agentName"),
    me: t("notify.me"),
    reply: t("notify.reply"),
    replyHint: t("notify.replyHint"),
    quickTitle: t("notify.quickTitle"),
    quickText: t("notify.quickText"),
    quickSaved: t("notify.quickSaved"),
    quickNote: t("notify.quickNote"),
    quickTask: t("notify.quickTask"),
    quickAgent: t("notify.quickAgent"),
    quickNoteHint: t("notify.quickNoteHint"),
    quickTaskHint: t("notify.quickTaskHint"),
    quickAgentHint: t("notify.quickAgentHint"),
    privateTimer: t("notify.privateTimer"),
    privateToday: t("notify.privateToday"),
    privateAgent: t("notify.privateAgent"),
    privateReminder: t("notify.privateReminder"),
  };
}
