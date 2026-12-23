import { localDateOf, wallOf } from "@study/workspace-module";
import type { CheckinNote, DayNote, TimerNote } from "../platform/notify";
import { TASK_SNOOZE_MS } from "./shadeDay";

/**
 * Вікно з планом поверх застосунків на час задачі (W8k, docs/workspace/PROACTIVE.md «Реалізація
 * W8k»): чиста функція «стан шторки + «Ще 5 хв» + зараз → чи є задача, заради якої показувати план».
 *
 * На телефоні вирішує Kotlin без WebView — `FocusRule.kt` у plugins/lifeos-focus є двійником цього
 * файлу: змінюєш одне — зміни й друге. Обидва перевіряються на тих самих прикладах
 * (`focusRule.cases.ts` → `fixtures/focus-cases.json` плагіна). Тут функція працює лише в демо.
 *
 * Чогось бракує, застаріло чи не читається — «задачі немає»: вікна не буде.
 */

/** Таймер, що йде довше, найімовірніше забули: він не рахується. */
export const TIMER_MAX_MS = 12 * 60 * 60_000;
/** «Ще 5 хв». */
export const EXTRA_MS = 5 * 60_000;
export const EXTRA_MAX = 3;

/** «Ще 5 хв» з вікна плану; веде Kotlin, діє лише в день `date`. */
export interface FocusLocal {
  date?: string;
  /** Скільки разів узято «Ще 5 хв». */
  extra?: Record<string, number>;
  /** До якого часу діє «Ще 5 хв». */
  pause?: Record<string, number>;
}

/** Стан шторки (`ShadeState.read` у Kotlin). Поля могли не зберегтись — перевіряються. */
export interface FocusState {
  day?: Partial<DayNote> | null;
  log?: { snooze?: Record<string, number> } | null;
  timer?: Partial<TimerNote> | null;
  checkin?: Partial<CheckinNote> | null;
  /** Виконані в шторці, але ще не застосовані в базі. */
  done?: string[];
}

export interface FocusTask {
  taskId: string;
  name: string;
  /** Через таймер (інакше — плановий час). */
  byTimer: boolean;
  /** «18:45–19:15»; null — таймер іде поза плановим часом. */
  time: string | null;
  /** Плановий кінець; null — поки йде таймер. */
  until: number | null;
  /** Скільки ще разів можна «Ще 5 хв». */
  extraLeft: number;
}

export interface FocusTick {
  task: FocusTask | null;
  /** Коли відповідь може змінитися сама. */
  nextAt: number | null;
}

interface Slot {
  taskId: string;
  name: string;
  time: string;
  start: number;
  end: number;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = <T>(v: readonly T[] | null | undefined): readonly T[] => (Array.isArray(v) ? v : []);

/** Пояс, якого пристрій не знає, — невідомий час: краще без вікна. */
function knownZone(id: unknown): id is string {
  if (typeof id !== "string" || !id) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: id });
    return true;
  } catch {
    return false;
  }
}

/** Винятки попереднього дня не діють (повторювана задача має той самий id). */
const todayOf = (local: FocusLocal, date: string): FocusLocal =>
  local.date === date ? local : { date };

export function focusAt(state: FocusState, local: FocusLocal, now: number): FocusTick {
  const day = state.day;
  const horizon = num(day?.until);
  if (!day || horizon === null || now >= horizon || !knownZone(day.timeZone)) {
    return { task: null, nextAt: null };
  }
  const zone = day.timeZone;
  const done = list(state.done);
  let nextAt: number | null = null;
  const wake = (at: number) => {
    if (at > now && (nextAt === null || at < nextAt)) nextAt = at;
  };
  wake(horizon);
  const none = (): FocusTick => ({ task: null, nextAt });

  const slots: Slot[] = [];
  for (const s of list(day.slots)) {
    const start = num(s?.start);
    const end = num(s?.end);
    const taskId = str(s?.taskId);
    if (!taskId || start === null || end === null) continue;
    if (end <= start || done.includes(taskId)) continue;
    wake(start);
    wake(end);
    slots.push({ taskId, name: str(s.name), time: str(s.time), start, end });
  }
  // Перетин задач: та, що почалась пізніше, — як у шторці.
  const current = (taskId?: string): Slot | null => {
    let best: Slot | null = null;
    for (const s of slots) {
      if (taskId !== undefined && s.taskId !== taskId) continue;
      if (now < s.start || now >= s.end) continue;
      if (!best || s.start > best.start) best = s;
    }
    return best;
  };
  const range = (s: Slot) => `${s.time || wallOf(s.start, zone).time}–${wallOf(s.end, zone).time}`;

  const snooze = state.log?.snooze;
  const timer = state.timer;
  const at = num(timer?.at);
  const base = num(timer?.elapsedMs);
  const timed = str(timer?.taskId);
  let timerId: string | null = null;
  let timerStart = 0;
  if (
    timer &&
    timed &&
    at !== null &&
    base !== null &&
    timer.paused === false &&
    timer.taskDone !== true &&
    !done.includes(timed) &&
    base + Math.max(0, now - at) < TIMER_MAX_MS
  ) {
    timerId = timed;
    timerStart = at - base;
    wake(at + TIMER_MAX_MS - base);
  }

  // Відпочинок і «Не турбувати» — без вікна. Таймер сильніший: «Не турбувати» під час роботи —
  // про сповіщення, а відпочинок діє, лише якщо почався після таймера.
  const rests = state.checkin?.kind === "rest";
  const quietUntil = rests || state.checkin?.kind === "dnd" ? num(state.checkin?.until) : null;
  const quiet = quietUntil !== null && now < quietUntil;

  let task: Omit<FocusTask, "extraLeft">;
  if (timerId !== null) {
    // Таймер, запущений після «Пізніше», — власник передумав; натиснуте під час таймера — діє.
    const later = num(snooze?.[timerId]);
    if (later !== null && now < later && later - TASK_SNOOZE_MS >= timerStart) {
      wake(later);
      return none();
    }
    if (quiet && rests && (num(state.checkin?.at) ?? 0) >= timerStart) {
      wake(quietUntil);
      return none();
    }
    const s = current(timerId);
    const name = s?.name ?? slots.find((x) => x.taskId === timerId)?.name ?? str(timer?.title);
    task = { taskId: timerId, name, byTimer: true, time: s && range(s), until: null };
  } else {
    for (const q of list(day.quiet)) {
      const from = num(q?.from);
      const to = num(q?.to);
      if (from === null || to === null) continue;
      wake(from);
      if (now < from || now >= to) continue;
      wake(to);
      return none();
    }
    if (quiet) {
      wake(quietUntil);
      return none();
    }
    const s = current();
    if (!s) return none();
    const later = num(snooze?.[s.taskId]);
    if (later !== null && now < later) {
      wake(later);
      return none();
    }
    task = { taskId: s.taskId, name: s.name, byTimer: false, time: range(s), until: s.end };
  }

  const mine = todayOf(local, localDateOf(now, zone));
  const pause = num(mine.pause?.[task.taskId]);
  if (pause !== null && now < pause) {
    wake(pause);
    return none();
  }
  const used = num(mine.extra?.[task.taskId]) ?? 0;
  return { task: { ...task, extraLeft: Math.max(0, EXTRA_MAX - used) }, nextAt };
}

/** «Ще 5 хв»: не більше `EXTRA_MAX` на задачу за день; далі нічого не змінює. */
export function takeExtra(
  local: FocusLocal,
  taskId: string,
  date: string,
  now: number,
): FocusLocal {
  const o = todayOf(local, date);
  const used = num(o.extra?.[taskId]) ?? 0;
  if (used >= EXTRA_MAX) return o;
  return {
    ...o,
    extra: { ...o.extra, [taskId]: used + 1 },
    pause: { ...o.pause, [taskId]: now + EXTRA_MS },
  };
}
