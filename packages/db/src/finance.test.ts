import { describe, expect, it } from "vitest";
import { createRepository, openStore, pendingCount, SYNCED_TABLES, schema } from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

describe("finance tables", () => {
  it("registers synced tables as lww and keeps the market cache local", () => {
    for (const name of [
      "fin_account",
      "fin_category",
      "fin_tx",
      "fin_subscription",
      "fin_budget",
      "fin_holding",
      "fin_setting",
    ] as const) {
      expect(SYNCED_TABLES[name].mode).toBe("lww");
    }
    expect(Object.keys(SYNCED_TABLES)).not.toContain("fin_market_cache");
  });

  it("inserts, updates and soft-removes through the repository", async () => {
    let t = 1_750_000_000_000;
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => t });
    const accounts = createRepository(store, schema.finAccount);
    const txs = createRepository(store, schema.finTx);

    const acc = await accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    expect(acc.openingBalanceMinor).toBe(0);
    expect(acc.archived).toBe(false);
    expect(acc.deviceId).toBe(store.deviceId);

    const tx = await txs.insert({
      kind: "expense",
      amountMinor: 12_500,
      currency: "UAH",
      accountId: acc.id,
      baseAmountMinor: 12_500,
      title: "Coffee",
      occurredAt: t,
      localDate: "2026-12-13",
    });
    expect(await pendingCount(store)).toBe(2);

    t += 10;
    const upd = await txs.update(tx.id, { title: "Latte" });
    expect(upd?.title).toBe("Latte");
    expect(upd && upd.rev > tx.rev).toBe(true);

    expect(await txs.remove(tx.id)).toBe(true);
    expect(await txs.get(tx.id)).toBeUndefined();
    const raw = await store.db.select().from(schema.finTx).all();
    expect(raw).toHaveLength(1);
    expect(raw[0]?.isDeleted).toBe(true);
    expect(await pendingCount(store)).toBe(4);
  });

  it("creates the other finance tables with defaults", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const sub = await createRepository(store, schema.finSubscription).insert({
      title: "Music",
      amountMinor: 9900,
      currency: "UAH",
      accountId: "a",
      period: "month",
      nextChargeOn: "2027-01-01",
    });
    expect(sub.every).toBe(1);
    expect(sub.remindDaysBefore).toBe(1);
    expect(sub.active).toBe(true);
    const cat = await createRepository(store, schema.finCategory).insert({
      name: "Food",
      kind: "expense",
      icon: "utensils",
      colorSlot: 1,
    });
    expect(cat.sort).toBe(0);
    await createRepository(store, schema.finBudget).insert({ month: "2026-12", limitMinor: 1 });
    await createRepository(store, schema.finHolding).insert({
      accountId: "a",
      symbol: "AAPL",
      asset: "stock",
      quantity: "1.5",
      currency: "USD",
    });
    await createRepository(store, schema.finSetting).insert({ key: "base", value: '"UAH"' });
    await store.db
      .insert(schema.finMarketCache)
      .values({ key: "q:AAPL", payload: "{}", fetchedAt: 1, source: "yahoo" });
  });
});
