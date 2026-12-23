import type { Row, schema } from "@study/db";
import type { PlanBlock } from "./planner";

/**
 * Що власник робить зараз (W8f, docs/workspace/PROACTIVE.md, рішення 9–10): чиста функція з
 * сигналів, які він дав сам, — таймер, «Чим я зайнятий», щойно виконана задача, блок дня.
 * Нічого не вгадує: без сигналу — `unknown`.
 */

export const CHECKIN_KINDS = ["working", "rest", "dnd"] as const;
export type CheckinKind = (typeof CHECKIN_KINDS)[number];
export const CHECKIN_MIN: Record<CheckinKind, number> = { working: 60, rest: 30, dnd: 60 };
export const CHECKIN_MAX_MIN = 12 * 60;

/** «Щойно виконав» — стільки після `completed_at`. */
export const JUST_DONE_MS = 10 * 60_000;
/** Відпочинок закінчився — стільки після кінця власник імовірно вільний. */
export const REST_OVER_MS = 60 * 60_000;

export type CheckinRow = Row<typeof schema.wsCheckin>;

/** Найновіший запис «Чим я зайнятий»; після «Завершити» `until` — момент завершення. */
export interface Checkin {
  kind: CheckinKind;
  text: string | null;
  startedAt: string;
  until: string;
}

const newer = (a: CheckinRow, b: CheckinRow) =>
  Date.parse(a.startedAt) - Date.parse(b.startedAt) || (a.rev < b.rev ? -1 : a.rev > b.rev ? 1 : 0);

/** Останній стан із журналу; `clear` закриває попередній раніше. Биті дати пропускаються. */
export function lastCheckin(rows: readonly CheckinRow[]): Checkin | null {
  const list = rows
    .filter((r) => !Number.isNaN(Date.parse(r.startedAt)) && !Number.isNaN(Date.parse(r.until)))
    .sort(newer);
  const i = list.findLastIndex((r) => r.kind !== "clear");
  const row = list[i];
  if (!row || row.kind === "clear") return null;
  const cleared = list[i + 1]?.startedAt;
  return {
    kind: row.kind,
    text: row.text,
    startedAt: row.startedAt,
    until: cleared && Date.parse(cleared) < Date.parse(row.until) ? cleared : row.until,
  };
}

/** Чи діє зараз: сам стан або null. */
export const activeCheckin = (c: Checkin | null | undefined, nowMs: number): Checkin | null =>
  c && nowMs < Date.parse(c.until) ? c : null;

export type PresenceState = "busy" | "idle" | "unknown";
export type PresenceReason = "timer" | CheckinKind | "just_done" | "rest_over" | "block" | "none";

export interface Presence {
  state: PresenceState;
  reason: PresenceReason;
  /** UTC ISO; null — кінець невідомий (іде таймер). */
  until: string | null;
  /** Блок дня зараз, навіть коли вирішив сильніший сигнал. */
  block: Pick<PlanBlock, "id" | "kind" | "label" | "startAt" | "endAt"> | null;
}

export interface PresenceInput {
  nowMs: number;
  /** Таймер іде (не на паузі). */
  timerRunning: boolean;
  checkin: Checkin | null;
  /** Останнє виконання задачі, epoch мс. */
  lastDoneAt: number | null;
  blocks: readonly PlanBlock[];
}

/** Блоки, у яких власник зайнятий не задачами. `work` / `focus` / `free` — невідомо. */
const BUSY_BLOCKS: readonly PlanBlock["kind"][] = ["sleep", "gym", "meal", "commute", "custom"];

export function presenceAt(x: PresenceInput): Presence {
  const { nowMs, checkin } = x;
  const current = x.blocks.filter(
    (v) => Date.parse(v.startAt) <= nowMs && nowMs < Date.parse(v.endAt),
  );
  // Фактичне тренування може лягти поверх блоку шаблону — воно й вирішує.
  const b = current.find((v) => v.source === "sport") ?? current[0];
  const block = b
    ? { id: b.id, kind: b.kind, label: b.label, startAt: b.startAt, endAt: b.endAt }
    : null;
  const out = (state: PresenceState, reason: PresenceReason, until: string | null): Presence => ({
    state,
    reason,
    until,
    block,
  });
  const after = (ms: number) => new Date(ms).toISOString();
  if (x.timerRunning) return out("busy", "timer", null);
  const active = activeCheckin(checkin, nowMs);
  if (active) return out("busy", active.kind, active.until);
  if (block && BUSY_BLOCKS.includes(block.kind)) return out("busy", "block", block.endAt);
  if (x.lastDoneAt !== null && x.lastDoneAt <= nowMs && nowMs - x.lastDoneAt < JUST_DONE_MS) {
    return out("idle", "just_done", after(x.lastDoneAt + JUST_DONE_MS));
  }
  if (checkin?.kind === "rest") {
    const end = Date.parse(checkin.until);
    if (nowMs - end < REST_OVER_MS) return out("idle", "rest_over", after(end + REST_OVER_MS));
  }
  return out("unknown", block ? "block" : "none", block?.endAt ?? null);
}
