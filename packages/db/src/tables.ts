import { getTableColumns } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as s from "./schema";

/**
 * Реєстр синхронізованих таблиць (ім'я в SQL → таблиця + режим злиття).
 * `lww` — Last-Write-Wins за rev; `append` — тільки дописування (журнали).
 */
export const SYNCED_TABLES = {
  media: { table: s.media, mode: "lww" },
  media_episode: { table: s.mediaEpisode, mode: "lww" },
  media_progress: { table: s.mediaProgress, mode: "lww" },
  vocab_word: { table: s.vocabWord, mode: "lww" },
  vocab_context: { table: s.vocabContext, mode: "lww" },
  srs_card: { table: s.srsCard, mode: "lww" },
  srs_review_log: { table: s.srsReviewLog, mode: "append" },
  activity_log: { table: s.activityLog, mode: "append" },
  training_attempt: { table: s.trainingAttempt, mode: "append" },
  lesson_attempt: { table: s.lessonAttempt, mode: "append" },
  book: { table: s.book, mode: "lww" },
  book_mark: { table: s.bookMark, mode: "lww" },
  reading_attempt: { table: s.readingAttempt, mode: "append" },
  benchmark_result: { table: s.benchmarkResult, mode: "append" },
  fin_account: { table: s.finAccount, mode: "lww" },
  fin_category: { table: s.finCategory, mode: "lww" },
  fin_tx: { table: s.finTx, mode: "lww" },
  fin_subscription: { table: s.finSubscription, mode: "lww" },
  fin_budget: { table: s.finBudget, mode: "lww" },
  fin_holding: { table: s.finHolding, mode: "lww" },
  fin_setting: { table: s.finSetting, mode: "lww" },
  ws_project: { table: s.wsProject, mode: "lww" },
  ws_task: { table: s.wsTask, mode: "lww" },
  ws_time_entry: { table: s.wsTimeEntry, mode: "lww" },
  ws_checkin: { table: s.wsCheckin, mode: "append" },
  ws_setting: { table: s.wsSetting, mode: "lww" },
  ws_day_template: { table: s.wsDayTemplate, mode: "lww" },
  ws_day_plan: { table: s.wsDayPlan, mode: "lww" },
  ws_goal: { table: s.wsGoal, mode: "lww" },
  agent_profile: { table: s.agentProfile, mode: "lww" },
  agent_thread: { table: s.agentThread, mode: "lww" },
  agent_message: { table: s.agentMessage, mode: "lww" },
  agent_proposal: { table: s.agentProposal, mode: "lww" },
  agent_proposal_decision: { table: s.agentProposalDecision, mode: "append" },
  agent_question: { table: s.agentQuestion, mode: "lww" },
  sp_exercise: { table: s.spExercise, mode: "lww" },
  sp_plan: { table: s.spPlan, mode: "lww" },
  sp_plan_day: { table: s.spPlanDay, mode: "lww" },
  sp_plan_item: { table: s.spPlanItem, mode: "lww" },
  sp_workout: { table: s.spWorkout, mode: "lww" },
  sp_set: { table: s.spSet, mode: "lww" },
  sp_body_metric: { table: s.spBodyMetric, mode: "append" },
  sp_photo: { table: s.spPhoto, mode: "lww" },
  sp_setting: { table: s.spSetting, mode: "lww" },
} as const satisfies Record<string, { table: SQLiteTable; mode: "lww" | "append" }>;

export type SyncedTableName = keyof typeof SYNCED_TABLES;
export type SyncedTable = (typeof SYNCED_TABLES)[SyncedTableName]["table"];

export function isSyncedTableName(name: string): name is SyncedTableName {
  return Object.hasOwn(SYNCED_TABLES, name);
}

export function tableNameOf(table: SQLiteTable): SyncedTableName {
  for (const [name, entry] of Object.entries(SYNCED_TABLES)) {
    if (entry.table === table) return name as SyncedTableName;
  }
  throw new Error("Table is not registered in SYNCED_TABLES");
}

interface ColumnInfo {
  key: string;
  column: SQLiteColumn;
}

const columnCache = new WeakMap<SQLiteTable, Map<string, ColumnInfo>>();

/** Колонки таблиці за SQL-іменем (`created_at` → { key: "createdAt", column }). */
export function columnsBySqlName(table: SQLiteTable): Map<string, ColumnInfo> {
  let map = columnCache.get(table);
  if (!map) {
    map = new Map();
    for (const [key, column] of Object.entries(getTableColumns(table))) {
      map.set(column.name, { key, column: column as SQLiteColumn });
    }
    columnCache.set(table, map);
  }
  return map;
}

/** Рядок Drizzle (camelCase) → рядок для передачі (SQL-імена колонок). */
export function toWireRow(
  table: SQLiteTable,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, info] of columnsBySqlName(table)) {
    out[name] = row[info.key] ?? null;
  }
  return out;
}

/**
 * Рядок, що прийшов ззовні (з Google Sheets значення можуть стати рядками), → рядок Drizzle
 * з правильними типами. Невідомі колонки відкидаються; бракує обов'язкової — помилка.
 */
export function fromWireRow(
  table: SQLiteTable,
  wire: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, { key, column }] of columnsBySqlName(table)) {
    const raw = wire[name];
    const value = coerce(raw, column);
    if (value === null && column.notNull && !column.hasDefault) {
      throw new Error(`Missing required column ${name}`);
    }
    if (value !== null || !column.hasDefault) out[key] = value;
  }
  return out;
}

function coerce(raw: unknown, column: SQLiteColumn): unknown {
  if (raw === undefined || raw === null) return null;
  if (raw === "" && column.dataType !== "string") return null;
  if (raw === "" && !column.notNull) return null;
  switch (column.dataType) {
    case "number": {
      const n = typeof raw === "number" ? raw : Number(raw);
      if (Number.isNaN(n)) throw new Error(`Column ${column.name}: not a number`);
      return n;
    }
    case "boolean":
      return raw === true || raw === 1 || raw === "1" || String(raw).toLowerCase() === "true";
    default:
      return String(raw);
  }
}
