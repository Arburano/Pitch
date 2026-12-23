import {
  isSyncedTableName,
  type LocalStore,
  type OutboxBatch,
  SYNCED_TABLES,
  type SyncedTableName,
  schema,
  type WireChange,
} from "@study/db";
import { asc, getTableColumns, inArray } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

/** Яку таблицю синхронізувати (ім'я в SQL). */
export type TableFilter = (table: string) => boolean;

/** Список таблиць або предикат → предикат; лише зареєстровані в `SYNCED_TABLES`. */
export function outboxFilter(tables: readonly SyncedTableName[] | TableFilter): TableFilter {
  if (typeof tables === "function") return (t) => isSyncedTableName(t) && tables(t);
  const set = new Set<string>(tables);
  return (t) => set.has(t);
}

/** Рядок Drizzle → формат передачі (SQL-імена колонок), як `toWireRow` у `@study/db`. */
function wireRow(table: SQLiteTable, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    out[(column as SQLiteColumn).name] = row[key] ?? null;
  }
  return out;
}

/**
 * `collectOutbox` лише для таблиць фільтра: читає з черги лише їхні записи (інші лишаються)
 * і повертає точні `seqs` для підтвердження — `ackOutbox(upToSeq)` прибрав би й чужі.
 */
export async function collectOutboxFor(
  store: LocalStore,
  filter: TableFilter,
  limit = 500,
): Promise<OutboxBatch & { seqs: number[] }> {
  const { db } = store;
  const { syncOutbox } = schema;
  const names = (Object.keys(SYNCED_TABLES) as SyncedTableName[]).filter(filter);
  if (names.length === 0) return { upToSeq: 0, changes: [], seqs: [] };
  const entries = await db
    .select()
    .from(syncOutbox)
    .where(inArray(syncOutbox.tableName, names))
    .orderBy(asc(syncOutbox.seq))
    .limit(limit)
    .all();
  if (entries.length === 0) return { upToSeq: 0, changes: [], seqs: [] };

  const idsByTable = new Map<SyncedTableName, Set<string>>();
  for (const e of entries) {
    if (!isSyncedTableName(e.tableName)) continue;
    const ids = idsByTable.get(e.tableName) ?? new Set<string>();
    ids.add(e.rowId);
    idsByTable.set(e.tableName, ids);
  }
  const changes: WireChange[] = [];
  for (const [name, ids] of idsByTable) {
    const table = SYNCED_TABLES[name].table as SQLiteTable;
    const idCol = (table as unknown as { id: SQLiteColumn }).id;
    const rows = await db
      .select()
      .from(table)
      .where(inArray(idCol, [...ids]))
      .all();
    for (const row of rows) {
      changes.push({ table: name, row: wireRow(table, row as Record<string, unknown>) });
    }
  }
  const seqs = entries.map((e) => e.seq);
  return { upToSeq: seqs[seqs.length - 1] ?? 0, changes, seqs };
}

/** Прибрати з черги саме ці записи (чужі таблиці лишаються). */
export async function ackSeqs(store: LocalStore, seqs: number[]): Promise<void> {
  const { syncOutbox } = schema;
  // SQLite має межу на кількість параметрів — пачками.
  for (let i = 0; i < seqs.length; i += 500) {
    await store.db.delete(syncOutbox).where(inArray(syncOutbox.seq, seqs.slice(i, i + 500)));
  }
}
