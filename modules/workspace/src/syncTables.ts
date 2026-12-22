import { SYNCED_TABLES, type SyncedTableName } from "@study/db";

/** Дані Workspace: задачі, час, план дня, розмови агента. Нотатки — файли (Syncthing). */
const isOwn = (t: string) => t.startsWith("ws_") || t.startsWith("agent_");

/**
 * Із Sport — лише читання (рішення 31): план тренувань і сесії. Жодна команда Workspace їх не
 * пише, тож у чергу вони не потрапляють.
 */
export const SPORT_READ_TABLES = [
  "sp_plan",
  "sp_plan_day",
  "sp_workout",
] as const satisfies readonly SyncedTableName[];

/** Із Finance — лише читання: найближчі списання й витрати місяця. Рахунки й активи не беремо. */
export const FINANCE_READ_TABLES = [
  "fin_subscription",
  "fin_budget",
  "fin_tx",
  "fin_category",
  "fin_setting",
] as const satisfies readonly SyncedTableName[];

/** Зі Study — лише читання: хвилини навчання й де зупинилися у відео. Словник не беремо. */
export const STUDY_READ_TABLES = [
  "activity_log",
  "media",
  "media_episode",
  "media_progress",
] as const satisfies readonly SyncedTableName[];

/** Фільтр `syncOnce` для Workspace. */
export const WORKSPACE_SYNC_TABLES: readonly SyncedTableName[] = [
  ...(Object.keys(SYNCED_TABLES) as SyncedTableName[]).filter(isOwn),
  ...SPORT_READ_TABLES,
  ...FINANCE_READ_TABLES,
  ...STUDY_READ_TABLES,
];
