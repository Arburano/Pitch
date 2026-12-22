import { SYNCED_TABLES, type SyncedTableName } from "@study/db";

/** Фільтр `syncOnce` для Sport: усі `sp_*`. План дня в Workspace читає частину з них. */
export const SPORT_SYNC_TABLES: readonly SyncedTableName[] = (
  Object.keys(SYNCED_TABLES) as SyncedTableName[]
).filter((t) => t.startsWith("sp_"));
