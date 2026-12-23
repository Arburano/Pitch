import { HlcClock, uuidv7 } from "@study/core";
import { eq, sql } from "drizzle-orm";
import { createDatabase, type Database } from "./client";
import type { SqlExecutor } from "./executor";
import { migrate } from "./migrate";
import { localMeta } from "./schema";

/** Відкрита локальна БД пристрою: Drizzle + годинник HLC + ідентифікатор пристрою. */
export interface LocalStore {
  db: Database;
  executor: SqlExecutor;
  deviceId: string;
  clock: HlcClock;
  now: () => number;
}

export interface OpenStoreOptions {
  /** Префікс нового device_id: `pc`, `android`, `web`. Використовується лише при першому запуску. */
  deviceKind: string;
  now?: () => number;
}

export const META = {
  deviceId: "device_id",
  hlc: "hlc_last",
  syncCursor: "sync_cursor",
  lastSyncAt: "last_sync_at",
  /** JSON: таблиці, які ця база читає з сервера (для курсора — див. `syncOnce`). */
  syncTables: "sync_tables",
  /** JSON {built, entries, forms} встановленого словника EN → UK. */
  dictionary: "dictionary_en",
} as const;

export async function openStore(
  executor: SqlExecutor,
  opts: OpenStoreOptions,
): Promise<LocalStore> {
  await migrate(executor);
  const db = createDatabase(executor);
  const now = opts.now ?? Date.now;

  let deviceId = await getMeta(db, META.deviceId);
  if (!deviceId) {
    // Короткий і читабельний (видно в Google Sheets): `android-0193ab12`.
    deviceId = `${opts.deviceKind}-${uuidv7(now()).replace(/-/g, "").slice(-8)}`;
    await setMeta(db, META.deviceId, deviceId);
  }
  const lastRev = (await getMeta(db, META.hlc)) ?? undefined;
  const clock = new HlcClock(deviceId, now, lastRev);
  return { db, executor, deviceId, clock, now };
}

export async function getMeta(db: Database, key: string): Promise<string | null> {
  const row = await db.select().from(localMeta).where(eq(localMeta.key, key)).get();
  return row?.value ?? null;
}

export function setMetaQuery(db: Database, key: string, value: string) {
  return db
    .insert(localMeta)
    .values({ key, value })
    .onConflictDoUpdate({
      target: localMeta.key,
      set: { value, updatedAt: sql`(unixepoch() * 1000)` },
    });
}

export async function setMeta(db: Database, key: string, value: string): Promise<void> {
  await setMetaQuery(db, key, value);
}
