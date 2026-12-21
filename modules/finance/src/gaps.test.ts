import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type Account,
  type AccountWithBalance,
  type Category,
  type ConvertResult,
  type DynamicsResult,
  divideByRate,
  type FinanceCtx,
  financeCommands,
  type Holding,
  type NetWorth,
  type RatesLookup,
  type SellResult,
  type StructureResult,
  soldCostMinor,
  type TagInfo,
  type Tx,
  type TxListResult,
} from "./index";

const RATES: Record<string, string> = { "USD:UAH": "40", "EUR:UAH": "50" };
const rates: RatesLookup = async (from, to) => RATES[`${from}:${to}`] ?? null;

async function harness() {
  const now = Date.parse("2026-12-14T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: FinanceCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv", rates };
  const registry = new Registry(financeCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  await run("finance.setup");
  const cats = await run<Category[]>("finance.category.list");
  const cat = (name: string) => cats.find((c) => c.name === name)?.id as string;
  const card = (await run<AccountWithBalance[]>("finance.account.list"))[0] as AccountWithBalance;
  const add = (name: string, kind: string, currency: string, openingBalance = "0") =>
    run<Account>("finance.account.add", { name, kind, currency, openingBalance });
  /** Вільні гроші рахунку й чистий капітал. */
  const cash = async (id: string) => {
    const nw = await run<NetWorth>("finance.networth");
    return {
      cash: nw.lines.find((l) => l.accountId === id)?.cashMinor,
      total: nw.totalMinor,
    };
  };
  return { run, cat, card, add, cash };
}

describe("finance.holding.sell", () => {
  it("sells a part: quantity, cost and free cash; the gain is an income", async () => {
    const h = await harness();
    const broker = await h.add("IBKR", "broker", "USD", "1 000");
    const voo = await h.run<Holding>("finance.holding.add", {
      accountId: broker.id,
      symbol: "VOO",
      quantity: "3",
      cost: "900",
    });
    expect((await h.cash(broker.id)).cash).toBe(10_000);
    const r = await h.run<SellResult>("finance.holding.sell", {
      id: voo.id,
      quantity: "1",
      price: "350.50",
    });
    expect(r).toMatchObject({
      proceedsMinor: 35_050,
      costMinor: 30_000,
      gainMinor: 5_050,
      transferTx: null,
    });
    expect(r.holding).toMatchObject({ quantity: "2", costMinor: 60_000 });
    expect(r.resultTx).toMatchObject({
      kind: "income",
      amountMinor: 5_050,
      baseAmountMinor: 202_000,
      accountId: broker.id,
    });
    expect((await h.cash(broker.id)).cash).toBe(10_000 + 35_050);
  });

  it("sells everything at a loss and moves the proceeds to an account in another currency", async () => {
    const h = await harness();
    const broker = await h.add("IBKR", "broker", "USD", "900");
    const eur = await h.add("EUR", "card", "EUR");
    const voo = await h.run<Holding>("finance.holding.add", {
      accountId: broker.id,
      symbol: "VOO",
      quantity: "0.3",
      cost: "900",
    });
    const r = await h.run<SellResult>("finance.holding.sell", {
      id: voo.id,
      quantity: "0,3",
      proceeds: "800",
      toAccountId: eur.id,
    });
    expect(r.holding).toBeNull();
    expect(r.resultTx).toMatchObject({ kind: "expense", amountMinor: 10_000 });
    // $800 × 40 / 50 = €640 — без прямого курсу USD→EUR, через гривню.
    expect(r.transferTx).toMatchObject({ amountMinor: 80_000, toAmountMinor: 64_000 });
    expect(await h.run<Holding[]>("finance.holding.list")).toEqual([]);
    expect((await h.cash(broker.id)).cash).toBe(0);
    expect((await h.cash(eur.id)).cash).toBe(64_000);
  });

  it.each([
    ["without a top-up", "USD", "USD", { cost: "900" }],
    ["with an unknown cost", "USD", "USD", {}],
    ["in another currency than the account", "UAH", "USD", { cost: "900" }],
  ])("free cash grows by the proceeds for a holding %s", async (_n, accCur, cur, cost) => {
    const h = await harness();
    const broker = await h.add("B", "broker", accCur, "100");
    const voo = await h.run<Holding>("finance.holding.add", {
      accountId: broker.id,
      symbol: "VOO",
      quantity: "2",
      currency: cur,
      ...cost,
    });
    const before = (await h.cash(broker.id)).cash ?? 0;
    for (const n of [1, 2]) {
      await h.run("finance.holding.sell", { id: voo.id, quantity: "1", price: "500" });
      const proceeds = accCur === "UAH" ? 50_000 * 40 : 50_000;
      expect((await h.cash(broker.id)).cash).toBe(before + n * proceeds);
    }
  });

  it("rejects bad input before writing anything", async () => {
    const h = await harness();
    const broker = await h.add("IBKR", "broker", "USD", "900");
    const voo = await h.run<Holding>("finance.holding.add", {
      accountId: broker.id,
      symbol: "VOO",
      quantity: "2",
      cost: "900",
    });
    const sell = (x: object) =>
      h.run("finance.holding.sell", { id: voo.id, quantity: "1", price: "500", ...x });
    await expect(sell({ quantity: "2.01" })).rejects.toThrow(/Only 2/);
    await expect(sell({ price: undefined })).rejects.toThrow(/price or proceeds/);
    await expect(sell({ toAccountId: broker.id })).rejects.toThrow(/another account/);
    await expect(sell({ occurredAt: "2026-02-31" })).rejects.toThrow(/date/);
    const pln = await h.add("PLN", "card", "PLN");
    await expect(sell({ toAccountId: pln.id })).rejects.toThrow(/rate/);
    expect(await h.run<Holding[]>("finance.holding.list")).toMatchObject([
      { quantity: "2", costMinor: 90_000 },
    ]);
    expect((await h.run<TxListResult>("finance.tx.list")).count).toBe(0);
  });

  it("splits cost and inverts rates exactly", () => {
    expect(soldCostMinor(10_000, "1", "3")).toBe(3_333);
    expect(soldCostMinor(140_000, "0.0155", "0.031")).toBe(70_000);
    expect(divideByRate(4_150_000, "UAH", "USD", "41.5")).toBe(100_000);
    expect(divideByRate(4_000_000, "UAH", "BTC", "4000000")).toBe(1_000_000);
  });
});

describe("tags, search and account filter", () => {
  it("lists tags with totals and searches counterparty and tag", async () => {
    const h = await harness();
    await h.run("finance.tx.add", { amount: "100", tag: " Відпустка ", occurredAt: "2026-12-01" });
    await h.run("finance.tx.add", { amount: "50", tag: "Відпустка", occurredAt: "2026-12-05" });
    await h.run("finance.tx.add", { amount: "7", tag: "Авто", occurredAt: "2026-12-03" });
    const plain = await h.run<Tx>("finance.tx.add", {
      amount: "9",
      tag: " ",
      counterparty: "ОККО",
    });
    expect(plain.tag).toBeNull();
    const tags = await h.run<TagInfo[]>("finance.tag.list");
    expect(tags.map((t) => [t.tag, t.count, t.expenseMinor, t.lastDate])).toEqual([
      ["Відпустка", 2, 15_000, "2026-12-05"],
      ["Авто", 1, 700, "2026-12-03"],
    ]);
    const find = (q: string) => h.run<TxListResult>("finance.tx.list", { q });
    expect((await find("відпуст")).count).toBe(2);
    expect((await find("окко")).count).toBe(1);
  });

  it("structure and dynamics can be limited to one account", async () => {
    const h = await harness();
    const cash = await h.add("Готівка", "cash", "UAH");
    const food = h.cat("Продукти");
    await h.run("finance.tx.add", { amount: "100", categoryId: food, occurredAt: "2026-12-01" });
    await h.run("finance.tx.add", {
      amount: "30",
      categoryId: food,
      accountId: cash.id,
      occurredAt: "2026-12-02",
    });
    const s = await h.run<StructureResult>("finance.analytics.structure", { accountId: cash.id });
    expect(s.totalMinor).toBe(3_000);
    expect(s.months.at(-1)?.totalMinor).toBe(3_000);
    const d = await h.run<DynamicsResult>("finance.analytics.dynamics", { accountId: cash.id });
    expect(d.lastMinor).toBe(3_000);
    expect((await h.run<StructureResult>("finance.analytics.structure")).totalMinor).toBe(13_000);
  });

  it("a changed amount of a same-currency transfer changes what was received", async () => {
    const h = await harness();
    const cash = await h.add("Готівка", "cash", "UAH");
    const usd = await h.add("USD", "cash", "USD");
    const upd = (id: string, x: object) => h.run<Tx>("finance.tx.update", { id, ...x });
    const same = await h.run<Tx>("finance.tx.add", {
      kind: "transfer",
      amount: "100",
      toAccountId: cash.id,
    });
    expect((await upd(same.id, { amount: "250" })).toAmountMinor).toBe(25_000);
    const cross = await h.run<Tx>("finance.tx.add", {
      kind: "transfer",
      amount: "400",
      toAccountId: usd.id,
      toAmount: "10",
    });
    expect((await upd(cross.id, { amount: "410" })).toAmountMinor).toBe(1_000);
  });

  it("converts at the day's rate through the base currency", async () => {
    const h = await harness();
    const conv = (from: string, to?: string) =>
      h.run<ConvertResult>("finance.market.convert", { amountMinor: 10_000, from, to });
    expect((await conv("USD")).minor).toBe(400_000);
    expect((await conv("UAH", "USD")).minor).toBe(250);
    expect((await conv("USD", "EUR")).minor).toBe(8_000);
    expect((await conv("PLN")).minor).toBeNull();
  });

  it("an automatic title follows the category; a custom one stays", async () => {
    const h = await harness();
    const cash = await h.add("Готівка", "cash", "UAH");
    const auto = await h.run<Tx>("finance.tx.add", { amount: "1", categoryId: h.cat("Продукти") });
    const upd = (id: string, x: object) => h.run<Tx>("finance.tx.update", { id, ...x });
    expect((await upd(auto.id, { categoryId: h.cat("Кафе") })).title).toBe("Кафе");
    expect((await upd(auto.id, { note: "x" })).title).toBe("Кафе");
    const moved = await upd(auto.id, { kind: "transfer", toAccountId: cash.id });
    expect(moved).toMatchObject({ kind: "transfer", title: "", toAmountMinor: 100 });
    const own = await h.run<Tx>("finance.tx.add", {
      amount: "1",
      title: "Сільпо",
      categoryId: h.cat("Продукти"),
    });
    expect((await upd(own.id, { categoryId: h.cat("Кафе") })).title).toBe("Сільпо");
  });
});
