import { Registry } from "@study/commands";
import { createRepository, openStore, pendingCount, schema, writeMarketCache } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type BackupImportResult,
  type Category,
  type CsvExport,
  csvCell,
  type FinanceBackup,
  type FinanceCtx,
  type FinanceSettings,
  financeCommands,
  type MarketCacheStatus,
  ratesFromMarket,
  type SetupResult,
  type SubDue,
  type Subscription,
  type Tx,
} from "./index";

async function harness(start = "2026-12-12T10:00:00Z", kind = "pc") {
  let now = Date.parse(start);
  const store = await openStore(createNodeExecutor(), { deviceKind: kind, now: () => now });
  const ctx: FinanceCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(financeCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const setup = await run<SetupResult>("finance.setup");
  const cats = await run<Category[]>("finance.category.list");
  const cat = (name: string) => cats.find((c) => c.name === name && c.kind === "expense")?.id;
  return {
    store,
    ctx,
    run,
    setup,
    cat,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("F9 settings", () => {
  it("has defaults for FX source, reminders and budget alerts", async () => {
    const h = await harness();
    expect(await h.run<FinanceSettings>("finance.settings.get")).toMatchObject({
      fxSource: "nbu",
      remindersEnabled: true,
      remindDaysDefault: 1,
      budgetAlerts: true,
    });
    await h.run("finance.settings.set", { key: "fxSource", value: "yahoo" });
    await h.run("finance.settings.set", { key: "remindDaysDefault", value: -1 });
    await expect(
      h.run("finance.settings.set", { key: "fxSource", value: "ecb" }),
    ).rejects.toThrow();
    await expect(
      h.run("finance.settings.set", { key: "remindDaysDefault", value: -2 }),
    ).rejects.toThrow();
    expect(await h.run<FinanceSettings>("finance.settings.get")).toMatchObject({
      fxSource: "yahoo",
      remindDaysDefault: -1,
    });
  });

  it("new subscriptions take the default reminder; -1 means no reminder", async () => {
    const h = await harness();
    await h.run("finance.settings.set", { key: "remindDaysDefault", value: 3 });
    const a = await h.run<Subscription>("finance.sub.add", {
      title: "A",
      amount: "100",
      nextChargeOn: "2026-12-14",
    });
    expect(a.remindDaysBefore).toBe(3);
    const b = await h.run<Subscription>("finance.sub.add", {
      title: "B",
      amount: "100",
      nextChargeOn: "2026-12-13",
      remindDaysBefore: -1,
    });
    expect(b.remindDaysBefore).toBe(-1);
    const due = await h.run<SubDue>("finance.sub.due", { days: 3 });
    expect(due.charges.map((c) => c.title).sort()).toEqual(["A", "B"]);
    expect(due.reminders.map((c) => c.title)).toEqual(["A"]);

    await h.run("finance.settings.set", { key: "remindersEnabled", value: false });
    expect((await h.run<SubDue>("finance.sub.due", { days: 3 })).reminders).toEqual([]);
  });

  it("manual FX source gives no automatic rates", async () => {
    let source: "nbu" | "manual" = "nbu";
    const market = {
      quote: async () => ({ ok: false as const, error: "unsupported" as const, message: "" }),
      history: async () => ({ ok: false as const, error: "unsupported" as const, message: "" }),
      fxRate: async (from: string, to: string, date: string) => ({
        ok: true as const,
        value: { from, to, date, rate: "41.5", asOf: date, source: "nbu" },
        fetchedAt: 0,
        stale: false,
      }),
    };
    const rates = ratesFromMarket(market, () => source);
    expect(await rates("USD", "UAH", "2026-12-12")).toBe("41.5");
    source = "manual";
    expect(await rates("USD", "UAH", "2026-12-12")).toBeNull();
    expect(await rates("UAH", "UAH", "2026-12-12")).toBe("1");
  });
});

describe("finance.export.csv", () => {
  it("escapes cells and guards against spreadsheet formulas", () => {
    expect(csvCell('Кафе "Львів", центр')).toBe('"Кафе ""Львів"", центр"');
    expect(csvCell("=HYPERLINK()")).toBe("'=HYPERLINK()");
    expect(csvCell(null)).toBe("");
    expect(csvCell(12)).toBe("12");
  });

  it("lists live operations with account, category, amounts and note", async () => {
    const h = await harness();
    await h.run("finance.tx.add", {
      kind: "expense",
      amount: "120,50",
      categoryId: h.cat("Кафе"),
      title: "Кава",
      note: "з другом",
      occurredAt: "2026-12-10",
    });
    const gone = await h.run<Tx>("finance.tx.add", {
      kind: "expense",
      amount: "5",
      occurredAt: "2026-12-11",
    });
    await h.run("finance.tx.delete", { id: gone.id });
    const csv = await h.run<CsvExport>("finance.export.csv");
    expect(csv.rows).toBe(1);
    expect(csv.filename).toBe("finance-all-2026-12-12.csv");
    const lines = csv.content.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "date,kind,account,to_account,category,title,amount,currency,base_amount,base_currency,note",
    );
    expect(lines[1]).toBe("2026-12-10,expense,Картка,,Кафе,Кава,120.50,UAH,120.50,UAH,з другом");
    const none = await h.run<CsvExport>("finance.export.csv", { from: "2026-12-11" });
    expect(none.rows).toBe(0);
  });
});

describe("finance.backup", () => {
  it("exports every fin_* table without the market cache", async () => {
    const h = await harness();
    await writeMarketCache(h.store.db, {
      key: "fx:USD:UAH:2026-12-12",
      payload: "{}",
      fetchedAt: 1,
      source: "nbu",
    });
    await h.run("finance.tx.add", { kind: "expense", amount: "10", occurredAt: "2026-12-12" });
    const b = await h.run<FinanceBackup>("finance.backup.export");
    expect(b.format).toBe("lifeos-finance-backup");
    expect(Object.keys(b.tables).sort()).toEqual([
      "fin_account",
      "fin_budget",
      "fin_category",
      "fin_holding",
      "fin_setting",
      "fin_subscription",
      "fin_tx",
    ]);
    expect(b.tables.fin_tx?.[0]).toMatchObject({ amount_minor: 1000, currency: "UAH" });
    expect(JSON.stringify(b)).not.toContain("fin_market_cache");
  });

  it("restores into an empty device, queues rows for sync and keeps newer local rows", async () => {
    const a = await harness();
    const tx = await a.run<Tx>("finance.tx.add", {
      kind: "expense",
      amount: "10",
      title: "old",
      occurredAt: "2026-12-12",
    });
    const backup = JSON.parse(
      JSON.stringify(await a.run<FinanceBackup>("finance.backup.export")),
    ) as FinanceBackup;

    // Новий пристрій: відновлення вставляє рядки з тим самим rev і ставить їх у чергу.
    const b = await harness("2026-12-13T10:00:00Z", "android");
    const before = await pendingCount(b.store);
    const r = await b.run<BackupImportResult>("finance.backup.import", { backup });
    expect(r.invalid).toBe(0);
    expect(r.tables.fin_tx).toMatchObject({ inserted: 1 });
    const restored = await b.run<Tx>("finance.tx.get", { id: tx.id });
    expect(restored).toMatchObject({ title: "old", rev: tx.rev });
    expect(await pendingCount(b.store)).toBeGreaterThan(before);

    // Локально новіша зміна не перезаписується старою копією; повтор — нічого не змінює.
    b.advance(60_000);
    await b.run("finance.tx.update", { id: tx.id, title: "new" });
    const again = await b.run<BackupImportResult>("finance.backup.import", { backup });
    expect(again.inserted + again.updated).toBe(0);
    expect((await b.run<Tx>("finance.tx.get", { id: tx.id })).title).toBe("new");

    // Новіша копія перекриває старіший локальний рядок (і видалення теж відновлюється).
    a.advance(5 * 86_400_000);
    await a.run("finance.tx.update", { id: tx.id, title: "newest" });
    await a.run("finance.tx.delete", { id: tx.id });
    const fresh = await a.run<FinanceBackup>("finance.backup.export");
    b.advance(5 * 86_400_000);
    const third = await b.run<BackupImportResult>("finance.backup.import", { backup: fresh });
    expect(third.tables.fin_tx).toMatchObject({ updated: 1 });
    const repo = createRepository(b.store, schema.finTx);
    expect(await repo.get(tx.id)).toBeUndefined();
  });

  it("rejects foreign files and skips broken rows and other tables", async () => {
    const h = await harness();
    await expect(h.run("finance.backup.import", { backup: { format: "x" } })).rejects.toThrow(
      /not a finance backup/,
    );
    const r = await h.run<BackupImportResult>("finance.backup.import", {
      backup: {
        format: "lifeos-finance-backup",
        version: 1,
        tables: {
          fin_tx: [{ id: "x" }],
          vocab_word: [{ id: "y" }],
          fin_market_cache: [],
        },
      },
    });
    expect(r).toMatchObject({ invalid: 1, inserted: 0 });
    expect(r.ignoredTables.sort()).toEqual(["fin_market_cache", "vocab_word"]);
  });
});

describe("finance.market.cache", () => {
  it("reports and clears the local cache", async () => {
    const h = await harness();
    expect(await h.run<MarketCacheStatus>("finance.market.cache.status")).toEqual({
      available: false,
      entries: 0,
      lastFetchedAt: null,
      sources: {},
    });
    for (const [key, source, at] of [
      ["fx:USD:UAH:2026-12-12", "nbu", 10],
      ["q:security:VOO", "yahoo", 20],
    ] as const) {
      await writeMarketCache(h.store.db, { key, payload: "{}", fetchedAt: at, source });
    }
    expect(await h.run<MarketCacheStatus>("finance.market.cache.status")).toMatchObject({
      entries: 2,
      lastFetchedAt: 20,
      sources: { nbu: 1, yahoo: 1 },
    });
    expect(await h.run("finance.market.cache.clear")).toEqual({ removed: 2 });
    expect(await h.run<MarketCacheStatus>("finance.market.cache.status")).toMatchObject({
      entries: 0,
    });
  });
});
