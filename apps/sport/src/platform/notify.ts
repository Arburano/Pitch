/**
 * Відпочинок і тренування в шторці Android — плагін `plugins/lifeos-notify` (той самий, що в
 * Workspace і Finance), команда `timer`: одне постійне сповіщення застосунку.
 *
 * - Тренування триває → секундомір від `startedAt` (`plannedMs: null`).
 * - Відпочинок → відлік до `endAt` (`plannedMs` = залишок); плагін ставить точний будильник
 *   на кінець, і сигнал «Відпочинок завершено» приходить з вимкненим екраном.
 * - Пропуск / «Далі» / новий підхід → знову секундомір (будильник знімається тим самим викликом).
 * - Завершення чи скасування → `timer: null`.
 *
 * Дії зі шторки (черга плагіна): «Стоп» на відпочинку = пропустити відпочинок, «Стоп» на
 * секундомірі = сховати сповіщення до наступного тренування, дотик = відкрити сесію. «Пауза»
 * для Sport не має сенсу — стан просто показується знову.
 */
import type { RestAlarmHost, WorkoutNote } from "./index";

export type NotifyPermission =
  | "granted"
  | "denied"
  | "prompt"
  | "prompt-with-rationale"
  | "unsupported";

export interface NotifyStatus {
  supported: boolean;
  permission: NotifyPermission;
  exactAlarms: boolean;
}

/** Тіло `timer` плагіна (`Clock` у Kotlin): `elapsedMs` на мить `at`. */
export interface TimerPayload {
  entryId: string;
  title: string;
  plannedMs: number | null;
  elapsedMs: number;
  at: number;
  paused: boolean;
}

export interface SessionState {
  workout: WorkoutNote | null;
  rest: { workoutId: string; endAt: number; title: string } | null;
  /** «Стоп» на секундомірі: не показувати секундомір цього тренування. */
  hiddenWorkoutId: string | null;
}

export const restEntry = (workoutId: string) => `rest:${workoutId}`;
export const workoutEntry = (workoutId: string) => `workout:${workoutId}`;

/** Що показати в шторці зараз (null — нічого). */
export function timerPayload(s: SessionState, now: number): TimerPayload | null {
  if (s.rest && s.rest.endAt > now) {
    return {
      entryId: restEntry(s.rest.workoutId),
      title: s.rest.title,
      plannedMs: s.rest.endAt - now,
      elapsedMs: 0,
      at: now,
      paused: false,
    };
  }
  const w = s.workout;
  if (!w || w.id === s.hiddenWorkoutId) return null;
  return {
    entryId: workoutEntry(w.id),
    title: w.title,
    plannedMs: null,
    elapsedMs: Math.max(0, now - w.startedAt),
    at: now,
    paused: false,
  };
}

/** Рядок черги плагіна: `{id, kind, payload, at}`. */
export interface QueueLine {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  at: number;
}

export function parseLines(lines: readonly string[]): QueueLine[] {
  const out: QueueLine[] = [];
  for (const raw of lines) {
    try {
      const v = JSON.parse(raw) as Partial<QueueLine>;
      if (typeof v.id !== "string" || typeof v.kind !== "string") continue;
      out.push({
        id: v.id,
        kind: v.kind,
        payload: v.payload && typeof v.payload === "object" ? v.payload : {},
        at: typeof v.at === "number" ? v.at : 0,
      });
    } catch {
      console.warn("sport: unreadable notification action skipped");
    }
  }
  return out;
}

export interface NotifyCore {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

export interface NotifyOptions {
  now?: () => number;
  /** Дотик до сповіщення — відкрити сесію. */
  onOpen?: () => void;
}

const PLUGIN = "plugin:lifeos-notify";

/**
 * Адаптер плагіна з тим самим інтерфейсом, що й сигнал у вкладці. Якщо плагіна немає або це ПК
 * (`status().supported === false`), повертає `fallback` (сигнал у вікні).
 */
export async function createNotifyRestAlarm(
  core: NotifyCore,
  fallback: RestAlarmHost,
  opts: NotifyOptions = {},
): Promise<RestAlarmHost & { drain(): Promise<void> }> {
  const now = opts.now ?? Date.now;
  const call = <T>(cmd: string, args?: Record<string, unknown>) =>
    core.invoke<T>(`${PLUGIN}|${cmd}`, args);
  let status: NotifyStatus;
  try {
    status = await call<NotifyStatus>("status");
  } catch (e) {
    console.warn("sport: notifications plugin unavailable", e);
    return { ...fallback, drain: async () => {} };
  }
  if (!status.supported) return { ...fallback, drain: async () => {} };

  const state: SessionState = { workout: null, rest: null, hiddenWorkoutId: null };
  const skips = new Set<() => void>();
  let asked = status.permission === "granted" || status.permission === "denied";
  // Виклики плагіна — по черзі: інакше старий стан може перезаписати новіший.
  let chain: Promise<unknown> = Promise.resolve();
  const queue = (f: () => Promise<unknown>) => {
    chain = chain.then(f).catch((e: unknown) => console.warn("sport: notification failed", e));
    return chain;
  };
  const push = () => queue(() => call("timer", { timer: timerPayload(state, now()) }));
  const askOnce = () => {
    if (asked) return;
    asked = true;
    void queue(() => call("request_permission"));
  };

  const drain = () =>
    queue(async () => {
      const { lines } = await call<{ lines: string[] }>("drain");
      const items = parseLines(lines ?? []);
      if (!items.length) return;
      let repaint = false;
      for (const it of items) {
        const entry = typeof it.payload.entryId === "string" ? it.payload.entryId : "";
        if (it.kind === "timer.stop" && entry.startsWith("rest:")) {
          state.rest = null;
          repaint = true;
          for (const f of skips) f();
        } else if (it.kind === "timer.stop" && entry.startsWith("workout:")) {
          state.hiddenWorkoutId = entry.slice("workout:".length);
        } else if (it.kind === "timer.pause" || it.kind === "timer.resume") {
          repaint = true;
        } else if (it.kind === "open" && it.payload.target === "timer") {
          opts.onOpen?.();
        }
      }
      await call("ack", { ids: items.map((i) => i.id) });
      if (repaint) await call("timer", { timer: timerPayload(state, now()) });
    });

  return {
    schedule(atMs, o) {
      const workoutId = state.workout?.id ?? "free";
      // Без звуку й вібрації будильник лише заважав би: лишаємо секундомір тренування.
      state.rest =
        o.sound || o.vibrate
          ? { workoutId, endAt: atMs, title: o.title ?? state.workout?.title ?? "" }
          : null;
      askOnce();
      void push();
    },
    cancel() {
      if (!state.rest) return;
      state.rest = null;
      void push();
    },
    workout(w) {
      if (w && state.workout?.id === w.id && state.workout.title === w.title) return;
      state.workout = w;
      if (!w) {
        state.rest = null;
        state.hiddenWorkoutId = null;
      } else askOnce();
      void push();
    },
    onSkip(fn) {
      skips.add(fn);
      return () => skips.delete(fn);
    },
    labels(labels) {
      void queue(() => call("configure", { hidePrivate: false, labels }));
    },
    drain: () => drain().then(() => undefined),
  };
}
