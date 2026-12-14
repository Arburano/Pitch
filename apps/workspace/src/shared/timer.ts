import {
  DATE_RE,
  elapsedMs,
  isValidDate,
  localDateOf,
  type TimeEntry,
  type TimeEntryView,
  zonedToUtc,
} from "@study/workspace-module";
import type { TFunction } from "../i18n";

const SEC = 1000;
const MIN = 60 * SEC;

/** Режими старту таймера в шторці: 25 / 50 хв, секундомір або своя тривалість. */
export const TIMER_MODES = ["25", "50", "stopwatch", "custom"] as const;
export type TimerMode = (typeof TIMER_MODES)[number];

/** Поля запису, з яких рахується годинник (без накопичення між тиками). */
export type ClockEntry = Pick<
  TimeEntry,
  "kind" | "plannedMinutes" | "startedAt" | "endedAt" | "pausedMs" | "pausedAt"
>;

export interface ClockState {
  elapsedMs: number;
  /** Плановий час pomodoro, мс; null — секундомір. */
  plannedMs: number | null;
  /** Скільки лишилось (pomodoro); 0 після закінчення. */
  remainingMs: number | null;
  overrunMs: number;
  overrun: boolean;
  /** Частка кільця 0…1 (pomodoro); для секундоміра — частка поточної хвилини. */
  progress: number;
  paused: boolean;
}

/** Стан годинника на момент `nowMs` — завжди з `started_at` і пауз запису. */
export function clockState(e: ClockEntry, nowMs: number): ClockState {
  const elapsed = elapsedMs(e, nowMs);
  const planned = e.kind === "pomodoro" && e.plannedMinutes ? e.plannedMinutes * MIN : null;
  const overrunMs = planned === null ? 0 : Math.max(0, elapsed - planned);
  return {
    elapsedMs: elapsed,
    plannedMs: planned,
    remainingMs: planned === null ? null : Math.max(0, planned - elapsed),
    overrunMs,
    overrun: planned !== null && elapsed > planned,
    progress: planned === null ? (elapsed % MIN) / MIN : Math.min(1, elapsed / planned),
    paused: e.endedAt === null && e.pausedAt !== null,
  };
}

/** Мілісекунди до кінця планового часу (для одного setTimeout), null — не потрібно. */
export function msUntilPlanned(e: ClockEntry, nowMs: number): number | null {
  const s = clockState(e, nowMs);
  if (s.plannedMs === null || s.paused || e.endedAt !== null || s.overrun) return null;
  return s.remainingMs;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 1 503 000 → «25:03»; понад годину — «1:02:03». Від'ємне читається як 0. */
export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / SEC);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Хвилини → «2 год 15 хв», «45 хв», «3 год»; 0 → «0 хв». */
export function formatMinutes(minutes: number, t: TFunction): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return t("time.min", { n: rest });
  if (rest === 0) return t("time.hours", { n: h });
  return t("time.hoursMin", { h, m: rest });
}

/** Мілісекунди → той самий формат, що й `formatMinutes`; менше пів хвилини — «< 1 хв». */
export const formatDuration = (ms: number, t: TFunction) =>
  ms < MIN / 2 ? t("time.lessMin") : formatMinutes(ms / MIN, t);

export interface DayGroup {
  date: string;
  totalMs: number;
  entries: TimeEntryView[];
}

/** Записи журналу по днях старту (місцева дата), новіші дні й записи — вище. */
export function groupByDay(entries: TimeEntryView[], timeZone: string): DayGroup[] {
  const map = new Map<string, DayGroup>();
  for (const e of entries) {
    const started = Date.parse(e.startedAt);
    if (Number.isNaN(started)) continue;
    const date = localDateOf(started, timeZone);
    const g = map.get(date) ?? { date, totalMs: 0, entries: [] };
    g.entries.push(e);
    g.totalMs += e.durationMs;
    map.set(date, g);
  }
  const groups = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  for (const g of groups) {
    g.entries.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }
  return groups;
}

/** «Своя» тривалість pomodoro: ціле 1…600 хв, інакше null. */
export function parseMinutes(raw: string, max = 600): number | null {
  const s = raw.trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= max ? n : null;
}

/** Вхід `ws.timer.start` для режиму шторки; null — своя тривалість невалідна. */
export function startInput(
  mode: TimerMode,
  custom: string,
): { kind: "pomodoro"; minutes: number } | { kind: "stopwatch" } | null {
  if (mode === "stopwatch") return { kind: "stopwatch" };
  if (mode === "25" || mode === "50") return { kind: "pomodoro", minutes: Number(mode) };
  const minutes = parseMinutes(custom);
  return minutes === null ? null : { kind: "pomodoro", minutes };
}

/**
 * Ручний запис журналу: дата й час початку (місцеві, у поясі пристрою) + хвилини →
 * вхід `ws.timer.add`. null — поля невалідні (майбутнє перевіряє сама команда).
 */
export function manualEntry(
  date: string,
  time: string,
  minutes: string,
  timeZone: string,
): { startedAt: string; minutes: number } | null {
  if (!DATE_RE.test(date) || !isValidDate(date)) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const m = parseMinutes(minutes, 24 * 60);
  if (m === null) return null;
  return { startedAt: new Date(zonedToUtc(date, time, timeZone)).toISOString(), minutes: m };
}
