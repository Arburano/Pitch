import { FINANCE_SYNC_TABLES } from "@study/finance-module";
import {
  createSyncController as createController,
  type SyncController,
  type SyncDeps,
} from "@study/sync";

export {
  isValidSyncUrl,
  SYNC_INTERVAL_MS,
  type SyncController,
  type SyncErrorKind,
  type SyncState,
} from "@study/sync";

/** Адреса конектора — у `local_meta` цього пристрою (не секрет, не синхронізується). */
export const SYNC_URL_META = "finance_sync_url";

/** Синхронізація Finance: лише таблиці `fin_*` (рішення 7). */
export const createSyncController = (
  deps: Omit<SyncDeps, "app" | "urlMeta" | "tables">,
): SyncController =>
  createController({
    ...deps,
    app: "finance",
    urlMeta: SYNC_URL_META,
    tables: FINANCE_SYNC_TABLES,
  });
