import { desc, eq, like } from "drizzle-orm";
import type { Database } from "./client";
import { finMarketCache } from "./schema";

/**
 * Кеш ринкових даних (`fin_market_cache`): локальна таблиця пристрою — без службових колонок,
 * поза `SYNCED_TABLES` і `sync_outbox`. Тому не через `createRepository`, а через ці функції:
 * будь-який рядок можна втратити й отримати знову з мережі.
 */
export interface MarketCacheRow {
  key: string;
  /** JSON. */
  payload: string;
  /** Мс UTC, коли значення отримано з мережі. */
  fetchedAt: number;
  source: string;
}

export async function readMarketCache(db: Database, key: string): Promise<MarketCacheRow | null> {
  const row = await db.select().from(finMarketCache).where(eq(finMarketCache.key, key)).get();
  return row ?? null;
}

/** Рядки з ключем, що починається з `prefix`, за спаданням ключа (дата в кінці ключа — найновіші першими). */
export async function listMarketCache(db: Database, prefix: string): Promise<MarketCacheRow[]> {
  // `_` і `%` у LIKE — шаблони: точну відповідність префіксу перевіряє фільтр нижче.
  return db
    .select()
    .from(finMarketCache)
    .where(like(finMarketCache.key, `${prefix}%`))
    .orderBy(desc(finMarketCache.key))
    .all()
    .then((rows) => rows.filter((r) => r.key.startsWith(prefix)));
}

export async function writeMarketCache(db: Database, row: MarketCacheRow): Promise<void> {
  await db
    .insert(finMarketCache)
    .values(row)
    .onConflictDoUpdate({
      target: finMarketCache.key,
      set: { payload: row.payload, fetchedAt: row.fetchedAt, source: row.source },
    });
}
