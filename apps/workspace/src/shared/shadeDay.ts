import { wallOf } from "@study/workspace-module";
import type { CheckinNote, DayNote, DaySlot, EveningNote, MorningNote } from "../platform/notify";

/**
 * Одне сповіщення про задачу в шторці (W8f, docs/workspace/PROACTIVE.md «Реалізація W8f»):
 * чиста функція «стан + зараз → що показати, чи дзвонити, коли прокинутись знову».
 *
 * На телефоні рішення приймає Kotlin без WebView — `DayShade.kt` у plugins/lifeos-notify є
 * дослівним двійником цього файлу: змінюєш одне — зміни й друге. Поведінку тримають тести тут.
 */

/** Ранковий план, пропущений довше (телефон був вимкнений), уже не показується. */
export const MORNING_LATE_MS = 2 * 60 * 60_000;
/** Вечірній план, пропущений довше, — уже ніч. */
export const EVENING_LATE_MS = 2 * 60 * 60_000;
/** Скільки назв у рядку вечірнього плану; решта — числом. */
export const EVENING_NAMES = 3;
/** Підказка, що запізнилась більше (Doze), уже недоречна. */
export const NUDGE_LATE_MS = 15 * 60_000;
/** «Пізніше» в сповіщенні задачі. */
export const TASK_SNOOZE_MS = 20 * 60_000;
/** Відкладена через північ задача ще живе стільки після свого часу. */
export const SNOOZE_LIFE_MS = 60 * 60_000;
/** Скільки ключів «уже дзвонило / вже підказано» пам'ятати. */
export const LOG_CAP = 40;

/** Що вже сталося в шторці; веде Kotlin, JS цього не бачить і не перезаписує. */
export interface ShadeLog {
  /** Найпізніший плановий початок, що вже був поточним: раніші задачі вважаються пропущеними. */
  cursor: number;
  /** `<taskId>@<час>` — про цей початок уже дзвонили (або користувач був у застосунку). */
  alerted: string[];
  /** taskId → до якого часу відкладено. */
  snooze: Record<string, number>;
  /** Коли востаннє показано «не почав». */
  nudgeAt: number;
  /** Ключі початків, підказку для яких уже показано або пропущено. */
  nudged: string[];
  /** Дата останнього показаного (або пропущеного) ранкового плану. */
  morning: string;
  /** Те саме для вечірнього; немає — журнал старішої версії. */
  evening?: string;
}

export const EMPTY_LOG: ShadeLog = {
  cursor: 0,
  alerted: [],
  snooze: {},
  nudgeAt: 0,
  nudged: [],
  morning: "",
};

export interface ShadeTimer {
  taskId?: string | null;
  paused: boolean;
}

export interface ShadeState {
  day: DayNote | null;
  log: ShadeLog;
  timer: ShadeTimer | null;
  /** «Чим я зайнятий», зокрема вже завершений; null — ще не було. */
  checkin?: CheckinNote | null;
}

export interface ShadeLabels {
  /** «Далі о {time} · {title}» */
  taskNext: string;
  /** «Ще не почато» */
  taskNotStarted: string;
}

/** Єдине сповіщення про задачу. */
export interface ShadeTask {
  mode: "current" | "next";
  taskId: string;
  title: string;
  text: string;
  /** Зі звуком (початок задачі, кінець «Пізніше», підказка). */
  alert: boolean;
  nudge: boolean;
  /** «Почати» — немає, поки таймер уже на цій задачі. */
  start: boolean;
  /** «Пізніше» — лише для поточної. */
  later: boolean;
}

export interface ShadeTick {
  log: ShadeLog;
  task: ShadeTask | null;
  morning: MorningNote | null;
  evening: EveningNote | null;
  /** Наступний (єдиний) будильник; null — нічого чекати. */
  nextAt: number | null;
}

/** Відпочинок і «Не турбувати» — без звуку; «Працюю над…» лише відкладає «не почав». */
export const isQuietCheckin = (c: CheckinNote | null | undefined, now: number): c is CheckinNote =>
  Boolean(c) && c?.kind !== "working" && now < (c?.until ?? 0);

/** Ефективний початок: плановий або кінець «Пізніше», якщо відкладено після нього. */
function effective(s: DaySlot, log: ShadeLog): number | null {
  const until = log.snooze[s.taskId];
  if (until === undefined || until < s.from) return s.start;
  return s.start === null || s.start < until ? until : s.start;
}

function expiry(s: DaySlot, eff: number | null): number {
  return eff !== null && eff !== s.start ? Math.max(s.until, eff + SNOOZE_LIFE_MS) : s.until;
}

const cap = (xs: readonly string[], x: string) => [...xs.filter((v) => v !== x), x].slice(-LOG_CAP);

/**
 * @param silent користувач зараз у застосунку або щойно натиснув дію в шторці: нічого не
 *   дзвонить, а те, що мало б задзвонити, вважається побаченим.
 */
export function tickDay(
  state: ShadeState,
  now: number,
  silent: boolean,
  labels: ShadeLabels,
): ShadeTick {
  const day = state.day;
  const log: ShadeLog = {
    ...state.log,
    snooze: Object.fromEntries(
      Object.entries(state.log.snooze).filter(([, until]) => until > now - 86_400_000),
    ),
  };
  let nextAt: number | null = null;
  const wake = (at: number) => {
    if (at > now && (nextAt === null || at < nextAt)) nextAt = at;
  };

  // ── «Чим я зайнятий» ──
  const checkin = state.checkin ?? null;
  const hush = isQuietCheckin(checkin, now);
  if (checkin) wake(checkin.until);
  if (!day) return { log, task: null, morning: null, evening: null, nextAt };

  // ── Ранковий план ──
  let morning: MorningNote | null = null;
  for (const m of day.mornings) {
    if (m.date <= log.morning) continue;
    if (m.at > now) {
      wake(m.at);
      continue;
    }
    if (!silent && now - m.at <= MORNING_LATE_MS) morning = m;
    log.morning = m.date;
  }

  // ── Вечірній план ──
  // Без `silent`: дія в шторці о 21:30 не повинна його з'їсти, а бачене каже `eveningSeen`.
  let evening: EveningNote | null = null;
  for (const e of day.evenings ?? []) {
    if (e.date <= (log.evening ?? "") || e.date <= (day.eveningSeen ?? "")) continue;
    if (e.at > now) {
      wake(e.at);
      continue;
    }
    // Відпочинок / «Не турбувати»: дочекатись кінця (на нього вже є будильник).
    if (hush) continue;
    if (now - e.at <= EVENING_LATE_MS) evening = e;
    log.evening = e.date;
  }
  if (!day.tasks) return { log, task: null, morning, evening, nextAt };

  // ── Яка задача ──
  let current: { s: DaySlot; eff: number } | null = null;
  let untimed: DaySlot | null = null;
  let next: { s: DaySlot; eff: number } | null = null;
  for (const s of day.slots) {
    const eff = effective(s, log);
    const until = expiry(s, eff);
    if (now >= until) continue;
    wake(s.from);
    wake(until);
    if (eff !== null) wake(eff);
    const visible = now >= s.from;
    if (eff !== null && eff <= now) {
      if (eff >= log.cursor) {
        const start = s.start ?? 0;
        const best = current ? (current.s.start ?? 0) : 0;
        if (!current || eff > current.eff || (eff === current.eff && start > best)) {
          current = { s, eff };
        }
        continue;
      }
    } else if (eff !== null) {
      if (visible && (!next || eff < next.eff)) next = { s, eff };
      continue;
    }
    if (s.start === null && visible && !untimed) untimed = s;
  }

  const timer = state.timer;
  const title = (s: DaySlot) => (s.time ? `${s.time} · ${s.name}` : s.name);
  const startable = (s: DaySlot) => timer?.taskId !== s.taskId;
  if (current) {
    const { s, eff } = current;
    if (s.start !== null) log.cursor = Math.max(log.cursor, s.start);
    const key = `${s.taskId}@${eff}`;
    let alert = false;
    if (hush) {
      // Поточна задача подзвонить, коли стан закінчиться; після відпочинку — навіть удруге.
      if (checkin?.kind === "rest") log.alerted = log.alerted.filter((k) => k !== key);
    } else if (!log.alerted.includes(key)) {
      alert = !silent && startable(s);
      log.alerted = cap(log.alerted, key);
    }
    // ── «Не почав» ──
    let nudge = false;
    if (day.nudgeGapMs > 0 && s.nudgeUntil !== null && !log.nudged.includes(key)) {
      const at = Math.max(eff, log.nudgeAt, checkin?.until ?? 0) + day.nudgeGapMs;
      if (at < s.nudgeUntil) {
        if (at > now) wake(at);
        else {
          nudge =
            !silent &&
            now < s.nudgeUntil &&
            now - at <= NUDGE_LATE_MS &&
            !(timer && !timer.paused) &&
            !day.quiet.some((q) => now >= q.from && now < q.to);
          log.nudged = cap(log.nudged, key);
          if (nudge) log.nudgeAt = now;
        }
      }
    }
    return {
      log,
      morning,
      evening,
      nextAt,
      task: {
        mode: "current",
        taskId: s.taskId,
        title: title(s),
        text: nudge ? [labels.taskNotStarted, s.text].filter(Boolean).join(" · ") : s.text,
        alert: alert || nudge,
        nudge,
        start: startable(s),
        later: true,
      },
    };
  }
  if (untimed) {
    const s = untimed;
    return {
      log,
      morning,
      evening,
      nextAt,
      task: {
        mode: "current",
        taskId: s.taskId,
        title: title(s),
        text: s.text,
        alert: false,
        nudge: false,
        start: startable(s),
        later: true,
      },
    };
  }
  if (next) {
    const { s, eff } = next;
    const time = eff === s.start && s.time ? s.time : wallOf(eff, day.timeZone).time;
    return {
      log,
      morning,
      evening,
      nextAt,
      task: {
        mode: "next",
        taskId: s.taskId,
        title: labels.taskNext.replace("{time}", () => time).replace("{title}", () => s.name),
        text: s.text,
        alert: false,
        nudge: false,
        start: startable(s),
        later: false,
      },
    };
  }
  return { log, task: null, morning, evening, nextAt };
}

/** Тексти вечірнього сповіщення: згорнутий рядок і розгорнуті. */
export function eveningText(e: EveningNote): { text: string; lines: string[] } {
  const short: string[] = [];
  const lines: string[] = [];
  for (const { short: tag, label, empty, items } of e.sections) {
    const n = items.length;
    if (n === 0) {
      if (empty) lines.push(empty);
      continue;
    }
    short.push(tag.replace("{n}", () => String(n)));
    const names = items.slice(0, EVENING_NAMES).map((x) => x.name);
    const more = n > EVENING_NAMES ? ` +${n - EVENING_NAMES}` : "";
    lines.push(`${label} (${n}): ${names.join(", ")}${more}`);
  }
  return { text: short.join(" · ") || (lines[0] ?? ""), lines };
}

/** «Виконано»: задача зникає з усіх днів розкладу (і йде в `done`), не чекаючи застосунку. */
export function dropTask(day: DayNote | null, taskId: string): DayNote | null {
  if (!day) return null;
  const evenings = day.evenings?.map((e) => ({
    ...e,
    sections: e.sections.map((x) => ({
      ...x,
      items: x.items.filter((i) => i.taskId !== taskId),
    })),
  }));
  const rest = evenings ? { ...day, evenings } : day;
  const gone = day.slots
    .filter((s) => s.taskId === taskId)
    .reduce<DaySlot | null>((a, s) => (a && a.until <= s.until ? a : s), null);
  if (!gone) return rest;
  return {
    ...rest,
    slots: day.slots.filter((s) => s.taskId !== taskId),
    done: [...(day.done ?? []), { taskId, name: gone.name, until: gone.until }],
  };
}

/** «Пізніше»: та сама задача знову о `now + 20 хв`, якщо її не змінить наступна. */
export function snoozeTask(log: ShadeLog, taskId: string, now: number): ShadeLog {
  return { ...log, snooze: { ...log.snooze, [taskId]: now + TASK_SNOOZE_MS } };
}

/** `state.json` v1 (W7) → v2: купа «Сьогодні» зникає, решта полів без змін. */
export function migrateState(raw: Record<string, unknown>): Record<string, unknown> {
  if (typeof raw.v === "number" && raw.v >= 2) return raw;
  const { today: _today, ...rest } = raw;
  return { ...rest, v: 2 };
}
