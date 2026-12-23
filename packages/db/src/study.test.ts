import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  createRepository,
  deleteBookSections,
  insertSong,
  listBookSections,
  listSongs,
  openStore,
  pendingCount,
  readAiCache,
  readBookBlocks,
  readSong,
  SYNCED_TABLES,
  schema,
  updateSong,
  writeAiCache,
  writeBookSections,
} from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

const open = () => openStore(createNodeExecutor(), { deviceKind: "test" });

describe("study v2 tables", () => {
  it("keeps other people's texts on the device", () => {
    const synced = Object.keys(SYNCED_TABLES);
    for (const local of ["book_section", "song", "ai_cache"]) expect(synced).not.toContain(local);
    expect(SYNCED_TABLES.reading_attempt.mode).toBe("append");
    expect(SYNCED_TABLES.lesson_attempt.mode).toBe("append");
    expect(SYNCED_TABLES.benchmark_result.mode).toBe("append");
    expect(SYNCED_TABLES.book_mark.mode).toBe("lww");
  });

  it("stores a card for a word with defaults", async () => {
    const store = await open();
    const cards = createRepository(store, schema.srsCard);
    const card = await cards.insert({ wordId: "w1", due: 5 });
    expect(card).toMatchObject({ kind: "word", learningSteps: 0, state: 0, front: null });
    expect(await cards.list(eq(schema.srsCard.wordId, "w1"))).toHaveLength(1);
  });

  it("replaces the text of a book and reads one section", async () => {
    const store = await open();
    const rows = [0, 1, 2].map((idx) => ({
      idx,
      title: `T${idx}`,
      level: 1,
      words: 10,
      blocks: `[${idx}]`,
    }));
    await writeBookSections(store.db, "b", rows);
    await writeBookSections(store.db, "b", rows.slice(0, 2));
    expect(await listBookSections(store.db, "b")).toEqual([
      { idx: 0, title: "T0", level: 1, words: 10 },
      { idx: 1, title: "T1", level: 1, words: 10 },
    ]);
    expect(await readBookBlocks(store.db, "b", 1)).toBe("[1]");
    expect(await readBookBlocks(store.db, "b", 2)).toBeNull();
    await deleteBookSections(store.db, "b");
    expect(await listBookSections(store.db, "b")).toEqual([]);
    expect(await pendingCount(store)).toBe(0);
  });

  it("stores songs and AI answers locally", async () => {
    const store = await open();
    await insertSong(store.db, {
      id: "s1",
      title: "Song",
      artist: "",
      lang: "en",
      audioRef: null,
      durationMs: null,
      lines: "[]",
      timed: false,
      source: "own",
      analysis: null,
      positionMs: 0,
      addedAt: 1,
      openedAt: 1,
    });
    await updateSong(store.db, "s1", { openedAt: 9, analysis: "{}" });
    expect((await listSongs(store.db)).map((s) => s.openedAt)).toEqual([9]);
    expect(await readSong(store.db, "nope")).toBeNull();
    await writeAiCache(store.db, "k", "1", 1);
    await writeAiCache(store.db, "k", "2", 2);
    expect(await readAiCache(store.db, "k")).toBe("2");
    expect(await pendingCount(store)).toBe(0);
  });
});
