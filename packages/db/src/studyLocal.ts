import { and, asc, desc, eq } from "drizzle-orm";
import type { Database } from "./client";
import { aiCache, bookSection, song } from "./schema";

/**
 * Локальні таблиці Study (`book_section`, `song`, `ai_cache`): чужі тексти й кеш лишаються на
 * пристрої — без службових колонок, поза `SYNCED_TABLES` і `sync_outbox`.
 */
export type BookSectionRow = typeof bookSection.$inferSelect;
export type SongRow = typeof song.$inferSelect;
export type SongPatch = Partial<Omit<SongRow, "id">>;

/** Записати текст книги повністю (повторний імпорт замінює попередній). */
export async function writeBookSections(
  db: Database,
  bookId: string,
  rows: readonly Omit<BookSectionRow, "bookId">[],
): Promise<void> {
  await db.delete(bookSection).where(eq(bookSection.bookId, bookId));
  // По одному: розділ може мати сотні кілобайтів, а ліміт — на весь запит.
  for (const row of rows) await db.insert(bookSection).values({ ...row, bookId });
}

/** Зміст книги без тексту. */
export async function listBookSections(
  db: Database,
  bookId: string,
): Promise<Omit<BookSectionRow, "blocks" | "bookId">[]> {
  return db
    .select({
      idx: bookSection.idx,
      title: bookSection.title,
      level: bookSection.level,
      words: bookSection.words,
    })
    .from(bookSection)
    .where(eq(bookSection.bookId, bookId))
    .orderBy(asc(bookSection.idx))
    .all();
}

export async function readBookBlocks(db: Database, bookId: string, idx: number) {
  const row = await db
    .select({ blocks: bookSection.blocks })
    .from(bookSection)
    .where(and(eq(bookSection.bookId, bookId), eq(bookSection.idx, idx)))
    .get();
  return row?.blocks ?? null;
}

export async function deleteBookSections(db: Database, bookId: string): Promise<void> {
  await db.delete(bookSection).where(eq(bookSection.bookId, bookId));
}

export async function listSongs(db: Database): Promise<SongRow[]> {
  return db.select().from(song).orderBy(desc(song.openedAt)).all();
}

export async function readSong(db: Database, id: string): Promise<SongRow | null> {
  return (await db.select().from(song).where(eq(song.id, id)).get()) ?? null;
}

export async function insertSong(db: Database, row: SongRow): Promise<void> {
  await db.insert(song).values(row);
}

export async function updateSong(db: Database, id: string, patch: SongPatch): Promise<void> {
  await db.update(song).set(patch).where(eq(song.id, id));
}

export async function deleteSong(db: Database, id: string): Promise<void> {
  await db.delete(song).where(eq(song.id, id));
}

export async function readAiCache(db: Database, key: string): Promise<string | null> {
  return (await db.select().from(aiCache).where(eq(aiCache.key, key)).get())?.value ?? null;
}

export async function writeAiCache(
  db: Database,
  key: string,
  value: string,
  now: number,
): Promise<void> {
  await db
    .insert(aiCache)
    .values({ key, value, createdAt: now })
    .onConflictDoUpdate({ target: aiCache.key, set: { value, createdAt: now } });
}
