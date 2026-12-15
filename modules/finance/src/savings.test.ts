import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type Account,
  type AccountWithBalance,
  type BuyResult,
  createMarketData,
  defaultChains,
  type FinanceCtx,
  financeCommands,
  type Holding,
  type HttpGet,
  type MarketData,
  type MarketResult,
  type NetWorth,
  type PriceHistory,
  type Quote,
  type RefreshResult,
  ratesFromMarket,
  type SavingsOverview,
  type SettleResult,
  type SummaryResult,
  type Tx,
} from "./index";

const NOW = "2026-12-14T10:00:00Z";

/** Детермінований ринок: VOO $500 (+1%), BTC $40 000, USD = 40 ₴; історія — лінійна. */
function stubMarket(opts: { offline?: boolean } = {}): MarketData & { calls: string[] } {
  const calls: string[] = [];
  const ok = <T>(value: T, stale = false): MarketResult<T> => ({
    ok: true,
    value,
    fetchedAt: Date.parse(NOW),
    stale,
  });
  const prices: Record<string, string> = { VOO: "500", BTC: "40000", AAPL: "200" };
  return {
    calls,
    async quote(symbol, asset = "security") {
      calls.push(`quote:${symbol}`);
      if (opts.offline) return { ok: false, error: "network", message: "offline" };
      const price = prices[symbol];
      if (!price) return { ok: false, error: "not_found", message: symbol };
      const q: Quote = {
        symbol,
        name: symbol === "VOO" ? "Vanguard S&P 500 ETF" : null,
        currency: "USD",
        price,
        prevClose: null,
        changeBp: asset === "crypto" ? -210 : 100,
        asOf: NOW,
        source: asset === "crypto" ? "coingecko" : "yahoo",
      };
      return ok(q);
    },
    async history(symbol, range) {
      calls.push(`history:${symbol}:${range}`);
      if (opts.offline) return { ok: false, error: "network", message: "offline" };
      const price = Number(prices[symbol] ?? 0);
      // 400 днів до сьогодні: ціна росте від 80% до 100%.
      const points = Array.from({ length: 400 }, (_, i) => {
        const d = new Date(Date.parse("2026-12-13T12:00:00Z") - (399 - i) * 86_400_000);
        return {
          date: d.toISOString().slice(0, 10),
          close: String((price * (0.8 + (0.2 * i) / 399)).toFixed(2)),
        };
      });
      const h: PriceHistory = {
        symbol,
        currency: "USD",
        range,
        points,
        asOf: NOW,
        source: "yahoo",
      };
      return ok(h);
    },
    async fxRate(from, to, date) {
      calls.push(`fx:${from}:${to}`);
      if (opts.offline) return { ok: false, error: "network", message: "offline" };
      const rates: Record<string, string> = { "USD:UAH": "40", "EUR:UAH": "44" };
      const rate = from === to ? "1" : rates[`${from}:${to}`];
      if (!rate) return { ok: false, error: "not_found", message: "" };
      return ok({ from, to, date, rate, asOf: date, source: "nbu" });
    },
  };
}

async function harness(market?: MarketData) {
  const store = await openStore(createNodeExecutor(), {
    deviceKind: "pc",
    now: () => Date.parse(NOW),
  });
  const ctx: FinanceCtx = {
    store,
    now: () => new Date(NOW),
    timeZone: "Europe/Kyiv",
    ...(market ? { market, rates: ratesFromMarket(market) } : {}),
  };
  const registry = new Registry(financeCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  await run("finance.setup");
  const card = (await run<AccountWithBalance[]>("finance.account.list"))[0] as AccountWithBalance;
  await run("finance.account.update", { id: card.id, openingBalanceMinor: 10_000_000 }); // 100 000 ₴
  return { ctx, run, card };
}

describe("holdings", () => {
  it("adds, lists, updates and deletes; quantity is an exact decimal string", async () => {
    const { run } = await harness();
    const broker = await run<Account>("finance.account.add", {
      name: "IBKR",
      kind: "broker",
      currency: "USD",
    });
    const h = await run<Holding>("finance.holding.add", {
      accountId: broker.id,
      symbol: "voo",
      asset: "etf",
      quantity: "3,0",
      cost: "1 500",
    });
    expect(h).toMatchObject({ symbol: "VOO", quantity: "3", costMinor: 150_000, currency: "USD" });
    await expect(
      run("finance.holding.add", { accountId: broker.id, symbol: "VOO", quantity: 1 }),
    ).rejects.toThrow(/already/);
    await expect(
      run("finance.holding.add", { accountId: broker.id, symbol: "X", quantity: "-1" }),
    ).rejects.toThrow();
    const u = await run<Holding>("finance.holding.update", {
      id: h.id,
      quantity: "2.5",
      cost: null,
    });
    expect(u).toMatchObject({ quantity: "2.5", costMinor: null });
    expect(await run<Holding[]>("finance.holding.list", { accountId: broker.id })).toHaveLength(1);
    await run("finance.holding.delete", { id: h.id });
    expect(await run<Holding[]>("finance.holding.list")).toEqual([]);
  });

  it("buy adds to an existing holding and can pay by transfer from another account", async () => {
    const { run, card } = await harness(stubMarket());
    const broker = await run<Account>("finance.account.add", {
      name: "IBKR",
      kind: "broker",
      currency: "USD",
    });
    const first = await run<BuyResult>("finance.holding.buy", {
      accountId: broker.id,
      symbol: "VOO",
      asset: "etf",
      quantity: "1.5",
      price: "480",
      payFromAccountId: card.id,
    });
    expect(first.holding).toMatchObject({ quantity: "1.5", costMinor: 72_000 });
    // $720 × 40 ₴ = 28 800 ₴ з картки, на брокер прийшло $720.
    expect(first.tx).toMatchObject({
      kind: "transfer",
      amountMinor: 2_880_000,
      toAmountMinor: 72_000,
      accountId: card.id,
    });
    const second = await run<BuyResult>("finance.holding.buy", {
      accountId: broker.id,
      symbol: "VOO",
      quantity: "0.5",
      cost: "250",
    });
    expect(second.tx).toBeNull();
    expect(second.holding).toMatchObject({
      id: first.holding.id,
      quantity: "2",
      costMinor: 97_000,
    });
  });
});

describe("savings overview and net worth", () => {
  async function seeded(market?: MarketData) {
    const h = await harness(market);
    const broker = await h.run<Account>("finance.account.add", {
      name: "IBKR",
      kind: "broker",
      currency: "USD",
      openingBalanceMinor: 200_000, // $2000 внесено
    });
    await h.run("finance.holding.add", {
      accountId: broker.id,
      symbol: "VOO",
      asset: "etf",
      quantity: "3",
      costMinor: 150_000, // $1500 → вільних $500
    });
    const wallet = await h.run<Account>("finance.account.add", {
      name: "Гаманець",
      kind: "crypto",
      currency: "USD",
    });
    await h.run("finance.holding.add", {
      accountId: wallet.id,
      symbol: "BTC",
      asset: "crypto",
      quantity: "0.031",
    });
    const deposit = await h.run<Account>("finance.account.add", {
      name: "Депозит",
      kind: "deposit",
      currency: "UAH",
      openingBalanceMinor: 15_000_000,
      rateBp: 1350,
      maturesOn: "2027-03-14",
    });
    return { ...h, broker, wallet, deposit };
  }

  it("totals positions at market value, deposits and free cash in the base currency", async () => {
    const market = stubMarket();
    const { run } = await seeded(market);
    const s = await run<SavingsOverview>("finance.savings.overview", { range: "6m" });
    expect(s.empty).toBe(false);
    // VOO 3 × $500 × 40 = 60 000 ₴; BTC 0.031 × 40 000 × 40 = 49 600 ₴.
    expect(s.broker.items[0]).toMatchObject({
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      valueMinor: 150_000,
      baseMinor: 6_000_000,
      dayChangeBp: 100,
      gainMinor: 0,
      priced: true,
    });
    expect(s.broker.sameCurrency).toEqual({ currency: "USD", minor: 150_000 });
    expect(s.crypto.items[0]).toMatchObject({
      symbol: "BTC",
      baseMinor: 4_960_000,
      dayChangeBp: -210,
    });
    expect(s.deposits.items[0]).toMatchObject({
      name: "Депозит",
      rateBp: 1350,
      maturesOn: "2027-03-14",
      matured: false,
      monthlyIncomeMinor: 168_750, // 150 000 × 13,5% / 12
    });
    // Вільні $500 на брокері = 20 000 ₴; гаманець — 0.
    expect(s.cash.find((c) => c.name === "IBKR")).toMatchObject({
      cashMinor: 50_000,
      baseMinor: 2_000_000,
    });
    expect(s.totalMinor).toBe(6_000_000 + 4_960_000 + 15_000_000 + 2_000_000);
    expect(s.series.at(-1)).toEqual({ date: "2026-12-14", valueMinor: s.totalMinor });
    // Історія росте → на кінець листопада вартість менша, зміна додатна.
    expect(s.month.fromDate).toBe("2026-11-30");
    expect(s.month.deltaMinor).toBeGreaterThan(0);
    expect(s.series.length).toBeGreaterThan(80);
    expect(s.series.length).toBeLessThanOrEqual(131);
    expect(s.market).toMatchObject({ sources: ["coingecko", "yahoo"], stale: false, unpriced: 0 });
    // Історія — річна, один запит на символ.
    expect(market.calls.filter((c) => c.startsWith("history:")).sort()).toEqual([
      "history:BTC:1y",
      "history:VOO:1y",
    ]);
  });

  it("offline without cache: positions at cost, flagged; never throws", async () => {
    const { run } = await seeded(stubMarket({ offline: true }));
    const s = await run<SavingsOverview>("finance.savings.overview", {});
    expect(s.broker.items[0]).toMatchObject({
      priced: false,
      valueMinor: 150_000,
      baseMinor: null,
    });
    expect(s.market).toMatchObject({ unpriced: 2, stale: true, error: "network" });
    expect(s.unconverted.length).toBe(2); // USD-рахунки без курсу
    expect(s.totalMinor).toBe(15_000_000);
  });

  it("without a market at all: empty state works and commands answer unsupported", async () => {
    const { run } = await harness();
    const s = await run<SavingsOverview>("finance.savings.overview", {});
    expect(s).toMatchObject({ empty: true, totalMinor: 0, market: { available: false } });
    expect(await run("finance.market.quote", { symbol: "VOO" })).toMatchObject({
      ok: false,
      error: "unsupported",
    });
    expect(await run<RefreshResult>("finance.market.refresh")).toMatchObject({ available: false });
  });

  it("net worth and analytics summary include holdings at market value", async () => {
    const { run } = await seeded(stubMarket());
    const nw = await run<NetWorth>("finance.networth");
    // Картка 100 000 + депозит 150 000 + брокер вільні 20 000 + VOO 60 000 + BTC 49 600.
    expect(nw.holdingsMinor).toBe(10_960_000);
    expect(nw.totalMinor).toBe(10_000_000 + 15_000_000 + 2_000_000 + 10_960_000);
    const sum = await run<SummaryResult>("finance.analytics.summary", { month: "2026-12" });
    expect(sum.netWorthMinor).toBe(nw.totalMinor);
    expect(sum.holdingsMinor).toBe(10_960_000);
  });

  it("deposit top-up is a transfer and raises the deposit", async () => {
    const { run, card, deposit } = await seeded(stubMarket());
    await run<Tx>("finance.tx.add", {
      kind: "transfer",
      accountId: card.id,
      toAccountId: deposit.id,
      amount: "5 000",
    });
    const s = await run<SavingsOverview>("finance.savings.overview", {});
    expect(s.deposits.items[0]?.balanceMinor).toBe(15_500_000);
    expect(s.month.deltaMinor).toBeGreaterThan(500_000);
  });

  it("refresh touches every holding and used currency", async () => {
    const market = stubMarket();
    const { run } = await seeded(market);
    const r = await run<RefreshResult>("finance.market.refresh");
    expect(r).toMatchObject({ available: true, failed: [] });
    expect(market.calls.sort()).toEqual(
      ["fx:USD:UAH", "history:BTC:1y", "history:VOO:1y", "quote:BTC", "quote:VOO"].sort(),
    );
  });
});

describe("ctx.rates from the market cache", () => {
  const FIX = join(import.meta.dirname, "market", "fixtures");
  it("USD operations and subscriptions convert once a rate is cached, even offline later", async () => {
    let offline = false;
    const http: HttpGet = async (url) => {
      if (offline) throw new TypeError("Failed to fetch");
      if (/bank\.gov\.ua.*valcode=USD/.test(url)) {
        return { status: 200, body: readFileSync(join(FIX, "nbu-usd.json"), "utf8") };
      }
      throw new TypeError("no fixture");
    };
    const store = await openStore(createNodeExecutor(), {
      deviceKind: "pc",
      now: () => Date.parse(NOW),
    });
    const market = createMarketData({
      store,
      chains: defaultChains(http),
      now: () => new Date(NOW),
      timeZone: "Europe/Kyiv",
    });
    const ctx: FinanceCtx = {
      store,
      now: () => new Date(NOW),
      timeZone: "Europe/Kyiv",
      market,
      rates: ratesFromMarket(market),
    };
    const registry = new Registry(financeCommands);
    const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
      const r = await registry.invoke(id, input, ctx, { caller: "user" });
      if (r.status !== "done") throw new Error("not done");
      return r.output as T;
    };
    await run("finance.setup");
    const usd = await run<Account>("finance.account.add", {
      name: "USD",
      kind: "card",
      currency: "USD",
    });
    const tx = await run<Tx>("finance.tx.add", {
      accountId: usd.id,
      amount: "10",
      occurredAt: "2026-12-14",
    });
    expect(tx).toMatchObject({ fxRate: "45.2412", baseAmountMinor: 45_241 });
    offline = true;
    const card = (await run<AccountWithBalance[]>("finance.account.list")).find(
      (a) => a.currency === "UAH",
    );
    await run("finance.sub.add", {
      title: "Cloud",
      amountMinor: 999,
      currency: "USD",
      period: "month",
      nextChargeOn: "2026-12-14",
      accountId: card?.id,
    });
    const settled = await run<SettleResult>("finance.sub.settle", { includeToday: true });
    expect(settled.failed).toEqual([]);
    expect(settled.charged).toHaveLength(1);
  });
});
