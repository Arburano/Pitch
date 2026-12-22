import { seedRev } from "@study/core";
import { and, eq, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { schemaTables } from "./schemaTables";
import { type LocalStore, META, setMetaQuery } from "./store";
import { SYNCED_TABLES, type SyncedTable, tableNameOf } from "./tables";

const SYNC_KEYS = ["id", "createdAt", "updatedAt", "rev", "deviceId", "isDeleted"] as const;
type SyncKey = (typeof SYNC_KEYS)[number];

export type NewRow<T extends SyncedTable> = Omit<T["$inferInsert"], SyncKey> & { id?: string };
export type Patch<T extends SyncedTable> = Partial<Omit<T["$inferInsert"], SyncKey>>;
export type Row<T extends SyncedTable> = T["$inferSelect"];

/**
 * Єдиний спосіб писати в синхронізовані таблиці: кожен запис отримує новий rev (HLC),
 * а в тій самій транзакції — рядок у sync_outbox і збережений стан годинника.
 */
export function createRepository<T extends SyncedTable>(store: LocalStore, table: T) {
  const name = tableNameOf(table);
  const appendOnly = SYNCED_TABLES[name].mode === "append";
  const t = table as unknown as SQLiteTable & Record<string, never>;
  const idCol = schemaTables.idColumn(table);
  const deletedCol = schemaTables.isDeletedColumn(table);
  const { db } = store;

  const outbox = (rowId: string, rev: string) =>
    db.insert(schemaTables.syncOutbox).values({ tableName: name, rowId, rev });

  async function get(id: string): Promise<Row<T> | undefined> {
    return (await db
      .select()
      .from(t)
      .where(and(eq(idCol, id), eq(deletedCol, false)))
      .get()) as Row<T> | undefined;
  }

  async function list(where?: SQL): Promise<Row<T>[]> {
    const active = eq(deletedCol, false);
    return (await db
      .select()
      .from(t)
      .where(where ? and(active, where) : active)
      .all()) as Row<T>[];
  }

  async function insertRow(values: NewRow<T>, rev: string, hlc = rev): Promise<Row<T>> {
    const now = store.now();
    const row = {
      ...values,
      id: values.id ?? schemaTables.newId(now),
      createdAt: now,
      updatedAt: now,
      rev,
      deviceId: store.deviceId,
      isDeleted: false,
    };
    await db.batch([
      db.insert(t).values(row as never),
      outbox(row.id, rev),
      setMetaQuery(db, META.hlc, hlc),
    ]);
    return (await get(row.id)) as Row<T>;
  }

  async function write(id: string, patch: Record<string, unknown>): Promise<boolean> {
    if (appendOnly) throw new Error(`${name} is append-only`);
    const exists = await db.select({ id: idCol }).from(t).where(eq(idCol, id)).get();
    if (!exists) return false;
    const rev = store.clock.tick();
    await db.batch([
      db
        .update(t)
        .set({ ...patch, updatedAt: store.now(), rev, deviceId: store.deviceId } as never)
        .where(eq(idCol, id)),
      outbox(id, rev),
      setMetaQuery(db, META.hlc, rev),
    ]);
    return true;
  }

  return {
    name,
    get,
    list,
    insert: (values: NewRow<T>) => insertRow(values, store.clock.tick()),
    /**
     * Типовий рядок із детермінованим id, який застосунок створює сам на кожному пристрої:
     * найменший `rev`, тож свіжа установка не затирає правок (чи видалення) з інших пристроїв.
     */
    seed: (values: NewRow<T> & { id: string }) =>
      insertRow(values, seedRev(store.deviceId), store.clock.tick()),
    /** Те саме для типового рядка, створеного до `seed`, якщо його ще не правили. */
    async demoteSeed(id: string): Promise<boolean> {
      const row = await get(id);
      const rev = seedRev(store.deviceId);
      if (appendOnly || !row || row.createdAt !== row.updatedAt || row.deviceId !== store.deviceId)
        return false;
      if (row.rev === rev) return false;
      await db.batch([
        db
          .update(t)
          .set({ rev } as never)
          .where(eq(idCol, id)),
        outbox(id, rev).onConflictDoNothing(),
      ]);
      return true;
    },
    /** Оновити поля. Повертає undefined, якщо рядка немає. */
    async update(id: string, patch: Patch<T>): Promise<Row<T> | undefined> {
      for (const key of SYNC_KEYS) {
        if (key in (patch as object)) throw new Error(`Cannot patch service column ${key}`);
      }
      return (await write(id, patch as Record<string, unknown>)) ? get(id) : undefined;
    },
    /** М'яке видалення: рядок лишається з is_deleted = 1, щоб інший пристрій дізнався. */
    async remove(id: string): Promise<boolean> {
      return write(id, { isDeleted: true });
    },
  };
}

export type Repository<T extends SyncedTable> = ReturnType<typeof createRepository<T>>;
