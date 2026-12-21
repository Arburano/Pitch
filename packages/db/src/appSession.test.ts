import { describe, expect, it } from "vitest";
import {
  type AppSessionRow,
  isSyncedTableName,
  listAppSessions,
  openStore,
  pendingCount,
  pruneAppSessions,
  SYNCED_TABLES,
  schema,
  upsertAppSessions,
} from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

const open = () => openStore(createNodeExecutor(), { deviceKind: "android" });
const s = (pkg: string, startMs: number, endMs: number, label = pkg): AppSessionRow => ({
  pkg,
  label,
  startMs,
  endMs,
});
const all = (store: Awaited<ReturnType<typeof open>>) => listAppSessions(store, 0, 1e15);

describe("ws_app_session (local only)", () => {
  it("is not a synced table and never reaches sync_outbox", async () => {
    expect(isSyncedTableName("ws_app_session")).toBe(false);
    expect(Object.values(SYNCED_TABLES).map((t) => t.table)).not.toContain(schema.wsAppSession);
    const store = await open();
    await upsertAppSessions(store, [s("a", 100, 200)]);
    await pruneAppSessions(store, 1000);
    expect(await pendingCount(store)).toBe(0);
  });

  it("re-importing the same range changes nothing", async () => {
    const store = await open();
    const rows = [s("a", 100, 200), s("b", 200, 300), s("a", 300, 400)];
    expect(await upsertAppSessions(store, rows)).toBe(3);
    expect(await upsertAppSessions(store, rows)).toBe(0);
    expect(await all(store)).toEqual(rows);
  });

  it("extends a session that was still open and absorbs one cut at the range start", async () => {
    const store = await open();
    await upsertAppSessions(store, [s("a", 100, 200)]);
    // Далі той самий сеанс: спершу довший, потім обрізаний початком нового діапазону.
    await upsertAppSessions(store, [s("a", 100, 250)]);
    await upsertAppSessions(store, [s("a", 150, 400)]);
    await upsertAppSessions(store, [s("a", 400, 500)]);
    expect(await all(store)).toEqual([s("a", 100, 500)]);
    // Раніший початок поглинає збережений рядок.
    await upsertAppSessions(store, [s("a", 50, 120)]);
    expect(await all(store)).toEqual([s("a", 50, 500)]);
  });

  it("keeps saved sessions the system has already forgotten", async () => {
    const store = await open();
    await upsertAppSessions(store, [s("a", 100, 200), s("b", 200, 300)]);
    await upsertAppSessions(store, [s("b", 250, 300)]);
    expect(await all(store)).toEqual([s("a", 100, 200), s("b", 200, 300)]);
  });

  it("does not merge different apps or separate sessions; skips broken rows", async () => {
    const store = await open();
    await upsertAppSessions(store, [
      s("a", 100, 200),
      s("a", 201, 300),
      s("b", 150, 160),
      s("c", 10, 10),
      s("c", 20, 5),
      s("", 1, 2),
    ]);
    expect((await all(store)).map((r) => [r.pkg, r.startMs])).toEqual([
      ["a", 100],
      ["b", 150],
      ["a", 201],
    ]);
  });

  it("handles more rows than one chunk", async () => {
    const store = await open();
    const rows = Array.from({ length: 450 }, (_, i) => s(`p${i % 7}`, i * 10, i * 10 + 5));
    expect(await upsertAppSessions(store, rows)).toBe(450);
    expect(await upsertAppSessions(store, rows)).toBe(0);
    // Один довгий сеанс на кожен застосунок поглинає всі його рядки.
    await upsertAppSessions(
      store,
      Array.from({ length: 7 }, (_, i) => s(`p${i}`, 0, 5000)),
    );
    expect(await all(store)).toHaveLength(7);
  });

  it("lists sessions overlapping a range and prunes by end", async () => {
    const store = await open();
    await upsertAppSessions(store, [s("a", 100, 200), s("b", 200, 300), s("c", 300, 400)]);
    expect((await listAppSessions(store, 200, 300)).map((r) => r.pkg)).toEqual(["b"]);
    expect((await listAppSessions(store, 199, 301)).map((r) => r.pkg)).toEqual(["a", "b", "c"]);
    expect(await pruneAppSessions(store, 300)).toBe(1);
    expect((await all(store)).map((r) => r.pkg)).toEqual(["b", "c"]);
    expect(await pruneAppSessions(store, 300)).toBe(0);
  });
});
