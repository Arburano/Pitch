import { SYNCED_TABLES, type SyncedTableName } from "@study/db";

/** Дані Workspace: задачі, час, план дня, розмови агента. Нотатки — файли (Syncthing). */
const isOwn = (t: string) => t.startsWith("ws_") || t.startsWith("agent_");

/**
 * Із Sport — лише читання (рішення 31): план тренувань і сесії. Жодна команда Workspace їх не
 * пише, тож у чергу вони не потрапляють. У фільтрі з першого дня: курсор сервера спільний, і
 * пропущених рядків база вже не отримала б.
 */
export const SPORT_READ_TABLES = [
  "sp_plan",
  "sp_plan_day",
  "sp_workout",
] as const satisfies readonly SyncedTableName[];

/** Фільтр `syncOnce` для Workspace. */
export const WORKSPACE_SYNC_TABLES: readonly SyncedTableName[] = [
  ...(Object.keys(SYNCED_TABLES) as SyncedTableName[]).filter(isOwn),
  ...SPORT_READ_TABLES,
];
