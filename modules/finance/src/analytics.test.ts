import { Registry } from "@study/commands";
import { openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type Budget,
  type BudgetHistory,
  type BudgetListResult,
  type BudgetMonth,
  type Category,
  type DynamicsResult,
  type FinanceCtx,
  financeCommands,
  type StructureResult,
  type SummaryResult,
  type Tx,
} from "./index";

async function harness(now = "2026-12-12T10:00:00Z") {
  const t = Date.parse(now);
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => t });
  const ctx: FinanceCtx = { store, now: () => new Date(t), timeZone: "Europe/Kyiv" };
  const registry = new Registry(financeCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const setup = await run<{ defaultAccountId: string }>("finance.setup");
  const cats = await run<Category[]>("finance.category.list");
  const cat = (name: string, kind = "expense") => {
    const c = cats.find((x) => x.name === name && x.kind === kind);
    if (!c) throw new Error(name);
    return c.id;
  };
  const spend = (date: string, amount: string, category: string | null, extra = {}) =>
    run<Tx>("finance.tx.add", {
      amount,
      occurredAt: date,
      ...(category ? { categoryId: cat(category) } : {}),
      ...extra,
    });
  const earn = (date: string, amount: string, category = "Зарплата") =>
    run<Tx>("finance.tx.add", {
      kind: "income",
      amount,
      occurredAt: date,
      categoryId: cat(category, "income"),
    });
  return { store, ctx, run, cat, spend, earn, card: setup.defaultAccountId };
}

describe("finance.analytics.structure", () => {
  it("totals categories with subcategories, shares in basis points and month bars", async () => {
    const h = await harness();
    const pool = await h.run<Category>("finance.category.add", {
      name: "Басейн",
      kind: "expense",
      parentId: h.cat("Розваги"),
    });
    await h.spend("2026-12-01", "600", "Житло");
    await h.spend("2026-12-02", "100", "Розваги");
    await h.spend("2026-12-03", "200", null, { categoryId: pool.id });
    await h.spend("2026-12-04", "100", null);
    const gone = await h.spend("2026-12-05", "5000", "Кафе");
    await h.run("finance.tx.delete", { id: gone.id });
    const cash = await h.run<{ id: string }>("finance.account.add", { name: "Cash" });
    await h.run("finance.tx.add", {
      kind: "transfer",
      amount: "999",
      toAccountId: cash.id,
      occurredAt: "2026-12-06",
    });
    await h.earn("2026-12-10", "3000");
    await h.spend("2026-11-15", "50", "Кафе");

    const s = await h.run<StructureResult>("finance.analytics.structure", { month: "2026-12" });
    expect(s).toMatchObject({
      kind: "expense",
      month: "2026-12",
      from: "2026-12-01",
      to: "2026-12-31",
      totalMinor: 100000,
      count: 4,
    });
    expect(s.categories.map((c) => [c.name, c.totalMinor, c.shareBp, c.count])).toEqual([
      ["Житло", 60000, 6000, 1],
      ["Розваги", 30000, 3000, 2],
      [null, 10000, 1000, 1],
    ]);
    const fun = s.categories[1];
    expect(fun?.children.map((c) => [c.name, c.totalMinor])).toEqual([
      ["Розваги", 10000],
      ["Басейн", 20000],
    ]);
    expect(s.categories[0]?.children).toEqual([]);
    expect(s.months.map((m) => [m.month, m.totalMinor])).toEqual([
      ["2026-07", 0],
      ["2026-08", 0],
      ["2026-09", 0],
      ["2026-10", 0],
      ["2026-11", 5000],
      ["2026-12", 100000],
    ]);
    expect(Object.values(s).every((v) => typeof v !== "number" || Number.isInteger(v))).toBe(true);

    const income = await h.run<StructureResult>("finance.analytics.structure", {
      kind: "income",
    });
    expect(income.categories.map((c) => [c.name, c.shareBp])).toEqual([["Зарплата", 10000]]);
    const range = await h.run<StructureResult>("finance.analytics.structure", {
      from: "2026-11-01",
      to: "2026-12-02",
      months: 2,
    });
    expect(range).toMatchObject({ month: null, totalMinor: 75000, count: 3 });
    expect(range.months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    await expect(
      h.run("finance.analytics.structure", { month: "2026-12", from: "2026-12-01" }),
    ).rejects.toThrow(/either/);
  });

  it("rounds shares half to even", async () => {
    const h = await harness();
    await h.spend("2026-12-01", "1", "Кафе");
    await h.spend("2026-12-01", "2", "Житло");
    const s = await h.run<StructureResult>("finance.analytics.structure");
    // 1/3 = 3333.33 bp, 2/3 = 6666.67 bp
    expect(s.categories.map((c) => c.shareBp)).toEqual([6667, 3333]);
  });
});

describe("finance.analytics.dynamics", () => {
  it("draws monthly series per top category and lists what grew", async () => {
    const h = await harness();
    for (const [m, cafe, home] of [
      ["2026-07", "100", "1000"],
      ["2026-08", "150", "1000"],
      ["2026-09", "200", "1000"],
      ["2026-10", "250", "1000"],
      ["2026-11", "300", "1000"],
    ] as const) {
      await h.spend(`${m}-05`, cafe, "Кафе");
      await h.spend(`${m}-01`, home, "Житло");
    }
    await h.spend("2026-07-20", "500", "Кафе"); // after the 12th: outside the July comparison
    await h.spend("2026-12-01", "1000", "Житло");
    await h.spend("2026-12-05", "400", "Кафе");
    await h.spend("2026-12-06", "30", "Транспорт");

    const d = await h.run<DynamicsResult>("finance.analytics.dynamics", { range: "6m" });
    expect(d.months).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(d.totals).toEqual([160000, 115000, 120000, 125000, 130000, 143000]);
    expect(d.series.map((s) => s.name)).toEqual(["Житло", "Кафе", "Транспорт"]);
    expect(d.series[1]?.values).toEqual([60000, 15000, 20000, 25000, 30000, 40000]);
    // December is partial: compared with July up to the 12th (1000 + 100).
    expect(d.compare).toEqual({ month: "2026-07", uptoDay: 12, totalMinor: 110000 });
    expect(d.change).toMatchObject({ deltaMinor: 33000, pctBp: 3000 });
    expect(d.lastMinor).toBe(143000);
    expect(d.grew.map((g) => [g.name, g.change.pctBp])).toEqual([
      ["Кафе", 30000],
      ["Транспорт", null],
    ]);
    expect(d.grew[0]?.points).toHaveLength(6);

    const three = await h.run<DynamicsResult>("finance.analytics.dynamics", {
      range: "3m",
      month: "2026-11",
      categories: [h.cat("Кафе")],
    });
    expect(three.months).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(three.compare).toEqual({ month: "2026-09", uptoDay: 30, totalMinor: 120000 });
    expect(three.series.map((s) => [s.name, s.values])).toEqual([["Кафе", [20000, 25000, 30000]]]);

    const all = await h.run<DynamicsResult>("finance.analytics.dynamics", { range: "all" });
    expect(all.months[0]).toBe("2026-07");
    const year = await h.run<DynamicsResult>("finance.analytics.dynamics", { range: "1y" });
    expect(year.months).toHaveLength(12);
  });

  it("has no change for a single month", async () => {
    const h = await harness();
    const d = await h.run<DynamicsResult>("finance.analytics.dynamics", { range: "all" });
    expect(d).toMatchObject({ months: ["2026-12"], change: null, grew: [], series: [] });
  });
});

describe("finance.analytics.summary", () => {
  it("sums net worth in base currency and splits the month by weeks", async () => {
    const h = await harness();
    await h.run("finance.account.update", { id: h.card, openingBalance: "10000" });
    const usd = await h.run<{ id: string }>("finance.account.add", {
      name: "USD",
      currency: "USD",
      openingBalance: "100",
    });
    await h.run("finance.tx.add", {
      accountId: usd.id,
      amount: "10",
      fxRate: "40",
      categoryId: h.cat("Кафе"),
      occurredAt: "2026-12-02",
    });
    const eur = await h.run<{ id: string }>("finance.account.add", {
      name: "EUR",
      currency: "EUR",
      openingBalance: "5",
    });
    await h.earn("2026-12-01", "1000");
    await h.spend("2026-12-07", "300", "Житло");
    await h.spend("2026-12-08", "100", "Кафе");
    await h.spend("2026-11-08", "70", "Кафе");

    const s = await h.run<SummaryResult>("finance.analytics.summary");
    // Card 10000 + 1000 − 300 − 100 − 70 (Nov); USD (100 − 10) × 40; EUR has no rate.
    expect(s).toMatchObject({
      month: "2026-12",
      baseCurrency: "UAH",
      netWorthMinor: 1053000 + 360000,
      netWorthAsOf: "2026-12-12",
      unconverted: [eur.id],
      expense: { totalMinor: 80000, count: 3 },
      income: { totalMinor: 100000, count: 1 },
      netMinor: 20000,
      uptoDay: 12,
    });
    // Opening = net worth − December flows (+1000 − 400 − 300 − 100 = +200).
    expect(s.openingMinor).toBe(1413000 - 20000);
    expect(s.balance).toHaveLength(12);
    expect(s.balance.slice(0, 8).map((v) => v - s.openingMinor)).toEqual([
      100000, 60000, 60000, 60000, 60000, 60000, 30000, 20000,
    ]);
    expect(s.balance.at(-1)).toBe(s.netWorthMinor);
    // 1 Dec 2026 is a Tuesday: weeks 1–6, 7–13, 14–20, 21–27, 28–31.
    expect(s.weeks.map((w) => [w.from.slice(8), w.to.slice(8), w.totalMinor])).toEqual([
      ["01", "06", 40000],
      ["07", "13", 40000],
      ["14", "20", 0],
      ["21", "27", 0],
      ["28", "31", 0],
    ]);
    expect(s.weeks[1]?.categories.map((c) => c.totalMinor)).toEqual([30000, 10000]);
    expect(s.months.map((m) => m.totalMinor)).toEqual([0, 0, 0, 0, 7000, 80000]);
    expect(s.legend.map((c) => c.name)).toEqual(["Кафе", "Житло"]);

    const past = await h.run<SummaryResult>("finance.analytics.summary", { month: "2026-11" });
    expect(past).toMatchObject({ uptoDay: 30, expense: { totalMinor: 7000, count: 1 } });
    expect(past.balance).toHaveLength(30);
  });
});

describe("finance.budget", () => {
  it("sets, lists, inherits and deletes limits", async () => {
    const h = await harness();
    const total = await h.run<Budget>("finance.budget.set", { month: "2026-10", limit: "50 000" });
    expect(total).toMatchObject({ month: "2026-10", categoryId: null, limitMinor: 5000000 });
    await h.run("finance.budget.set", { month: "2026-10", categoryId: h.cat("Кафе"), limit: 4000 });
    const again = await h.run<Budget>("finance.budget.set", {
      month: "2026-10",
      limitMinor: 5100000,
    });
    expect(again.id).toBe(total.id);

    const dec = await h.run<BudgetListResult>("finance.budget.list", { month: "2026-12" });
    expect(dec.inheritedFrom).toBe("2026-10");
    expect(dec.items).toHaveLength(2);
    expect(
      (await h.run<BudgetListResult>("finance.budget.list", { month: "2026-09" })).items,
    ).toEqual([]);

    // Changing an inherited month copies the inherited limits first.
    await h.run("finance.budget.set", { month: "2026-12", categoryId: h.cat("Кафе"), limit: 5000 });
    const own = await h.run<BudgetListResult>("finance.budget.list", { month: "2026-12" });
    expect(own.inheritedFrom).toBeNull();
    expect(own.items.map((b) => b.limitMinor).sort()).toEqual([500000, 5100000]);
    expect(
      (await h.run<BudgetListResult>("finance.budget.list", { month: "2026-11" })).inheritedFrom,
    ).toBe("2026-10");

    expect(
      await h.run("finance.budget.delete", { month: "2026-12", categoryId: h.cat("Кафе") }),
    ).toMatchObject({ deleted: true });
    const after = await h.run<BudgetListResult>("finance.budget.list", { month: "2026-12" });
    expect(after.items.map((b) => b.categoryId)).toEqual([null]);
    expect((await h.run<BudgetListResult>("finance.budget.list")).items).toHaveLength(3);

    await expect(
      h.run("finance.budget.set", { categoryId: h.cat("Зарплата", "income"), limit: 1 }),
    ).rejects.toThrow(/not an expense/);
    const sub = await h.run<Category>("finance.category.add", {
      name: "Кава",
      kind: "expense",
      parentId: h.cat("Кафе"),
    });
    await expect(h.run("finance.budget.set", { categoryId: sub.id, limit: 1 })).rejects.toThrow(
      /top-level/,
    );
    await expect(h.run("finance.budget.set", { limit: 0 })).rejects.toThrow(/positive/);
  });

  it("resolves duplicates from other devices by newest rev, deletes all of them", async () => {
    const h = await harness();
    const mine = await h.run<Budget>("finance.budget.set", { month: "2026-12", limit: "100" });
    await h.store.db.insert(schema.finBudget).values({
      id: "zz",
      createdAt: 1,
      updatedAt: 1,
      rev: "9999999999999-0000-zz",
      deviceId: "phone-1",
      month: "2026-12",
      categoryId: null,
      limitMinor: 777,
    });
    const m = await h.run<BudgetMonth>("finance.budget.month");
    expect(m.limitMinor).toBe(777);
    const upd = await h.run<Budget>("finance.budget.set", { month: "2026-12", limit: "9" });
    expect(upd.id).toBe("zz");
    await h.run("finance.budget.delete", { month: "2026-12" });
    expect((await h.run<BudgetListResult>("finance.budget.list")).items).toEqual([]);
    expect(mine.id).not.toBe("zz");
  });

  it("computes the month: left, per day allowance, pace and categories", async () => {
    const h = await harness(); // 12 Dec 2026: 20 days left including today
    await h.run("finance.budget.set", { month: "2026-12", limit: "10000" });
    await h.run("finance.budget.set", { month: "2026-12", categoryId: h.cat("Кафе"), limit: 500 });
    await h.run("finance.budget.set", {
      month: "2026-12",
      categoryId: h.cat("Житло"),
      limit: 4000,
    });
    await h.spend("2026-12-01", "3000", "Житло");
    await h.spend("2026-12-03", "400", "Кафе");
    await h.spend("2026-12-04", "200", "Кафе");
    await h.spend("2026-12-05", "100", null);

    const m = await h.run<BudgetMonth>("finance.budget.month");
    expect(m).toMatchObject({
      month: "2026-12",
      limitMinor: 1000000,
      totalExplicit: true,
      spentMinor: 370000,
      count: 4,
      leftMinor: 630000,
      spentBp: 3700,
      over: false,
      daysInMonth: 31,
      daysLeft: 20,
      perDayMinor: 31500,
      todayBp: 3871,
      aheadOfPace: false,
      inheritedFrom: null,
    });
    expect(
      m.categories.map((c) => [c.name, c.spentMinor, c.limitMinor, c.leftMinor, c.spentBp, c.over]),
    ).toEqual([
      ["Житло", 300000, 400000, 100000, 7500, false],
      ["Кафе", 60000, 50000, -10000, 12000, true],
      [null, 10000, null, null, null, false],
    ]);

    // Without a total the limit is the sum of category limits.
    await h.run("finance.budget.delete", { month: "2026-12" });
    const sum = await h.run<BudgetMonth>("finance.budget.month");
    expect(sum).toMatchObject({ limitMinor: 450000, totalExplicit: false, aheadOfPace: true });

    const past = await h.run<BudgetMonth>("finance.budget.month", { month: "2026-11" });
    expect(past).toMatchObject({ daysLeft: 0, todayBp: 10000, perDayMinor: null });
    const none = await h.run<BudgetMonth>("finance.budget.month", { month: "2026-10" });
    expect(none).toMatchObject({ limitMinor: null, leftMinor: null, spentBp: null });
  });

  it("reports history as % of limit per month and per top category", async () => {
    const h = await harness();
    await h.run("finance.budget.set", { month: "2026-10", limit: "1000" });
    await h.run("finance.budget.set", { month: "2026-10", categoryId: h.cat("Кафе"), limit: 200 });
    await h.spend("2026-10-02", "1100", "Кафе");
    await h.spend("2026-11-02", "300", "Житло");
    await h.spend("2026-11-03", "100", "Кафе");
    await h.spend("2026-12-02", "50", "Транспорт");

    const hist = await h.run<BudgetHistory>("finance.budget.history", { months: 3, top: 2 });
    expect(hist.top.map((c) => c.name)).toEqual(["Кафе", "Житло"]);
    expect(
      hist.months.map((m) => [m.month, m.complete, m.limitMinor, m.spentMinor, m.pctBp, m.over]),
    ).toEqual([
      ["2026-10", true, 100000, 110000, 11000, true],
      ["2026-11", true, 100000, 40000, 4000, false],
      ["2026-12", false, 100000, 5000, 500, false],
    ]);
    expect(hist.months[0]?.categories).toEqual([
      { categoryId: h.cat("Кафе"), spentMinor: 110000, limitMinor: 20000, pctBp: 55000 },
      { categoryId: h.cat("Житло"), spentMinor: 0, limitMinor: null, pctBp: null },
    ]);
    expect(hist.averageSpentMinor).toBe(75000);
    expect(hist.limitMinor).toBe(100000);
  });
});
