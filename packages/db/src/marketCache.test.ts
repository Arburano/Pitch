import { describe, expect, it } from "vitest";
import { listMarketCache, openStore, readMarketCache, writeMarketCache } from "./index";
import { syncOutbox } from "./schema";
import { createNodeExecutor } from "./testing/nodeExecutor";

describe("fin_market_cache helpers", () => {
  it("upserts, reads and lists by prefix without touching the outbox", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    expect(await readMarketCache(store.db, "fx:USD:UAH:2026-12-14")).toBeNull();
    await writeMarketCache(store.db, {
      key: "fx:USD:UAH:2026-12-13",
      payload: '{"rate":"45.1"}',
      fetchedAt: 1,
      source: "nbu",
    });
    await writeMarketCache(store.db, {
      key: "fx:USD:UAH:2026-12-14",
      payload: '{"rate":"45.2"}',
      fetchedAt: 2,
      source: "nbu",
    });
    await writeMarketCache(store.db, {
      key: "fx:USD:UAH:2026-12-14",
      payload: '{"rate":"45.3"}',
      fetchedAt: 3,
      source: "yahoo",
    });
    await writeMarketCache(store.db, {
      key: "fx:USDX:UAH:2026-12-15",
      payload: "{}",
      fetchedAt: 4,
      source: "nbu",
    });
    expect(await readMarketCache(store.db, "fx:USD:UAH:2026-12-14")).toEqual({
      key: "fx:USD:UAH:2026-12-14",
      payload: '{"rate":"45.3"}',
      fetchedAt: 3,
      source: "yahoo",
    });
    const rows = await listMarketCache(store.db, "fx:USD:UAH:");
    expect(rows.map((r) => r.key)).toEqual(["fx:USD:UAH:2026-12-14", "fx:USD:UAH:2026-12-13"]);
    // `_` у префіксі — не шаблон.
    expect(await listMarketCache(store.db, "fx_USD")).toEqual([]);
    expect(await store.db.select().from(syncOutbox).all()).toEqual([]);
  });
});
