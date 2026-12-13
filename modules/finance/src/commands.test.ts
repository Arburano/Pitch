import { Registry } from "@study/commands";
import { createRepository, openStore, pendingCount, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type AccountWithBalance,
  type Category,
  type FinanceCtx,
  financeCommands,
  type MonthSummary,
  type RatesLookup,
  type SetupResult,
  type Tx,
  type TxListResult,
} from "./index";

async function harness(opts: { now?: string; rates?: RatesLookup; timeZone?: string } = {}) {
  let now = Date.parse(opts.now ?? "2026-12-12T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: FinanceCtx = {
    store,
    now: () => new Date(now),
    timeZone: opts.timeZone ?? "Europe/Kyiv",
    ...(opts.rates ? { rates: opts.rates } : {}),
  };
  const registry = new Registry(financeCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const setup = await run<SetupResult>("finance.setup");
  const cats = await run<Category[]>("finance.category.list");
  const cat = (name: string, kind = "expense") => {
    const c = cats.find((x) => x.name === name && x.kind === kind);
    if (!c) throw new Error(name);
    return c.id;
  };
  return {
    store,
    ctx,
    registry,
    run,
    setup,
    cat,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

describe("finance.setup", () => {
  it("creates defaults once and is idempotent", async () => {
    const h = await harness();
    expect(h.setup).toMatchObject({ baseCurrency: "UAH", createdCategories: 15 });
    expect(h.setup.defaultAccountId).toBe(h.setup.createdAccountId);
    const again = await h.run<SetupResult>("finance.setup", { baseCurrency: "USD" });
    expect(again).toMatchObject({
      baseCurrency: "UAH",
      createdCategories: 0,
      createdAccountId: null,
      defaultAccountId: h.setup.defaultAccountId,
    });
    const cats = await h.run<Category[]>("finance.category.list");
    expect(cats.filter((c) => c.kind === "expense").map((c) => c.name)).toEqual([
      "Житло",
      "Продукти",
      "Кафе",
      "Транспорт",
      "Розваги",
      "Здоров'я",
      "Покупки",
      "Подорожі",
      "Підписки",
      "Інше",
    ]);
    expect(cats.filter((c) => c.kind === "income")).toHaveLength(5);
    expect(cats.every((c) => c.colorSlot >= 1 && c.colorSlot <= 8)).toBe(true);
    const accounts = await h.run<AccountWithBalance[]>("finance.account.list");
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ currency: "UAH", kind: "card", balanceMinor: 0 });
  });

  it("writes through the repository: rev and sync outbox", async () => {
    const h = await harness();
    const before = await pendingCount(h.store);
    expect(before).toBeGreaterThanOrEqual(18); // 15 categories + account + 2 settings
    await h.run("finance.tx.add", { amount: "10", categoryId: h.cat("Кафе") });
    expect(await pendingCount(h.store)).toBe(before + 1);
  });
});

describe("finance.tx", () => {
  it("adds an expense in base currency with local date in the device time zone", async () => {
    const h = await harness();
    const tx = await h.run<Tx>("finance.tx.add", {
      amount: "1 234,56",
      categoryId: h.cat("Продукти"),
      occurredAt: "2026-12-12T22:30:00Z",
    });
    expect(tx).toMatchObject({
      kind: "expense",
      amountMinor: 123456,
      currency: "UAH",
      baseAmountMinor: 123456,
      fxRate: "1",
      title: "Продукти",
      localDate: "2026-12-13",
      accountId: h.setup.defaultAccountId,
    });
    expect(await h.run<Tx>("finance.tx.get", { id: tx.id })).toEqual(tx);
  });

  it("requires a rate for foreign currency unless the lookup has one", async () => {
    const h = await harness();
    const usd = await h.run<{ id: string }>("finance.account.add", {
      name: "USD cash",
      kind: "cash",
      currency: "usd",
      openingBalance: "100",
    });
    await expect(
      h.run("finance.tx.add", { accountId: usd.id, amount: "10", categoryId: h.cat("Кафе") }),
    ).rejects.toThrow(/fxRate/);
    const tx = await h.run<Tx>("finance.tx.add", {
      accountId: usd.id,
      amount: "10.01",
      fxRate: "41.25",
      categoryId: h.cat("Кафе"),
    });
    expect(tx).toMatchObject({ currency: "USD", baseAmountMinor: 41291, fxRate: "41.25" });
    await expect(
      h.run("finance.tx.add", { accountId: usd.id, amount: "1", currency: "EUR" }),
    ).rejects.toThrow(/USD, not EUR/);

    const calls: string[] = [];
    const withRates = await harness({
      rates: async (from, to, date) => {
        calls.push(`${from}>${to}@${date}`);
        return from === "USD" ? "40.5" : null;
      },
    });
    const usd2 = await withRates.run<{ id: string }>("finance.account.add", {
      name: "USD",
      currency: "USD",
    });
    const t2 = await withRates.run<Tx>("finance.tx.add", { accountId: usd2.id, amount: 2 });
    expect(t2.baseAmountMinor).toBe(8100);
    expect(calls).toEqual(["USD>UAH@2026-12-12"]);
    const eur = await withRates.run<{ id: string }>("finance.account.add", {
      name: "EUR",
      currency: "EUR",
    });
    await expect(withRates.run("finance.tx.add", { accountId: eur.id, amount: 2 })).rejects.toThrow(
      /No EUR→UAH rate/,
    );
  });

  it("checks category kind against operation kind", async () => {
    const h = await harness();
    await expect(
      h.run("finance.tx.add", { kind: "income", amount: "5", categoryId: h.cat("Кафе") }),
    ).rejects.toThrow(/expense category, not income/);
    await expect(
      h.run("finance.tx.add", { amount: "0", categoryId: h.cat("Кафе") }),
    ).rejects.toThrow(/positive/);
    await expect(h.run("finance.tx.add", { amount: "abc" })).rejects.toThrow(/Not an amount/);
  });

  it("records transfers, keeps them out of totals and moves balances", async () => {
    const h = await harness();
    const card = h.setup.defaultAccountId as string;
    const cash = await h.run<{ id: string }>("finance.account.add", { name: "Cash", kind: "cash" });
    const usd = await h.run<{ id: string }>("finance.account.add", {
      name: "USD",
      currency: "USD",
    });
    await h.run("finance.tx.add", {
      kind: "income",
      amount: "1000",
      categoryId: h.cat("Зарплата", "income"),
    });
    await h.run("finance.tx.add", { kind: "transfer", amount: "200", toAccountId: cash.id });
    await expect(
      h.run("finance.tx.add", { kind: "transfer", amount: "410", toAccountId: usd.id }),
    ).rejects.toThrow(/toAmount is required/);
    await h.run("finance.tx.add", {
      kind: "transfer",
      amount: "410",
      toAccountId: usd.id,
      toAmount: "10",
    });
    await expect(
      h.run("finance.tx.add", { kind: "transfer", amount: "1", toAccountId: card }),
    ).rejects.toThrow(/two different accounts/);
    await expect(
      h.run("finance.tx.add", {
        kind: "transfer",
        amount: "1",
        toAccountId: cash.id,
        categoryId: h.cat("Кафе"),
      }),
    ).rejects.toThrow(/no category/);

    const accounts = await h.run<AccountWithBalance[]>("finance.account.list");
    const bal = Object.fromEntries(accounts.map((a) => [a.name, a.balanceMinor]));
    expect(bal).toEqual({ Картка: 39000, Cash: 20000, USD: 1000 });

    const list = await h.run<TxListResult>("finance.tx.list", { month: "2026-12" });
    expect(list.count).toBe(3);
    expect(list.totals).toEqual({ expenseMinor: 0, incomeMinor: 100000 });
    const transfers = await h.run<TxListResult>("finance.tx.list", {
      kind: "transfer",
      accountId: cash.id,
    });
    expect(transfers.count).toBe(1);
  });

  it("lists by day with filters, newest first", async () => {
    const h = await harness();
    const add = (at: string, amount: string, category: string, extra = {}) =>
      h.run<Tx>("finance.tx.add", {
        amount,
        categoryId: h.cat(category),
        occurredAt: at,
        ...extra,
      });
    await add("2026-11-30T12:00:00Z", "50", "Кафе");
    await add("2026-12-01T08:00:00Z", "100", "Кафе", { title: "Кава з Олею", tag: "friends" });
    await add("2026-12-01T09:00:00Z", "300", "Продукти", { note: "Сільпо" });
    await add("2026-12-02T09:00:00Z", "20", "Транспорт");
    await h.run("finance.tx.add", {
      kind: "income",
      amount: "500",
      categoryId: h.cat("Кешбек", "income"),
      occurredAt: "2026-12-02T10:00:00Z",
    });

    const dec = await h.run<TxListResult>("finance.tx.list", { month: "2026-12" });
    expect(dec.days.map((d) => d.date)).toEqual(["2026-12-02", "2026-12-01"]);
    expect(dec.days[0]?.totals).toEqual({ expenseMinor: 2000, incomeMinor: 50000 });
    expect(dec.days[1]?.totals).toEqual({ expenseMinor: 40000, incomeMinor: 0 });
    expect(dec.days[1]?.items.map((t) => t.amountMinor)).toEqual([30000, 10000]);
    expect(dec.totals).toEqual({ expenseMinor: 42000, incomeMinor: 50000 });

    const search = (input: object) =>
      h.run<TxListResult>("finance.tx.list", input).then((r) => r.count);
    expect(await search({ q: "олею" })).toBe(1);
    expect(await search({ q: "сільпо" })).toBe(1);
    expect(await search({ tag: "friends" })).toBe(1);
    expect(await search({ categoryId: h.cat("Кафе") })).toBe(2);
    expect(await search({ kind: "income" })).toBe(1);
    expect(await search({ from: "2026-11-30", to: "2026-12-01" })).toBe(3);
    expect(await search({ limit: 2 })).toBe(2);
    await expect(search({ month: "2026-12", from: "2026-12-01" })).rejects.toThrow(/either/);
  });

  it("updates with recomputed base amount and soft-deletes", async () => {
    const h = await harness();
    const usd = await h.run<{ id: string }>("finance.account.add", {
      name: "USD",
      currency: "USD",
    });
    const tx = await h.run<Tx>("finance.tx.add", {
      accountId: usd.id,
      amount: "10",
      fxRate: "40",
      categoryId: h.cat("Кафе"),
      occurredAt: "2026-12-10T10:00:00Z",
    });
    const upd = await h.run<Tx>("finance.tx.update", { id: tx.id, amount: "20" });
    expect(upd).toMatchObject({ amountMinor: 2000, baseAmountMinor: 80000, fxRate: "40" });
    expect(upd.rev > tx.rev).toBe(true);

    await expect(
      h.run("finance.tx.update", { id: tx.id, accountId: h.setup.defaultAccountId }),
    ).rejects.toThrow(/amount in UAH/);
    const moved = await h.run<Tx>("finance.tx.update", {
      id: tx.id,
      accountId: h.setup.defaultAccountId,
      amount: "800",
      occurredAt: "2026-12-11T23:30:00Z",
      note: "moved",
    });
    expect(moved).toMatchObject({
      currency: "UAH",
      amountMinor: 80000,
      baseAmountMinor: 80000,
      fxRate: "1",
      localDate: "2026-12-12",
      note: "moved",
      categoryId: h.cat("Кафе"),
    });
    const income = await h.run<Tx>("finance.tx.update", {
      id: tx.id,
      kind: "income",
      categoryId: h.cat("Кешбек", "income"),
    });
    expect(income.kind).toBe("income");

    expect(await h.run("finance.tx.delete", { id: tx.id })).toEqual({ id: tx.id, deleted: true });
    await expect(h.run("finance.tx.get", { id: tx.id })).rejects.toThrow(/not found/);
    const raw = await h.store.db.select().from(schema.finTx).all();
    expect(raw[0]?.isDeleted).toBe(true);
  });

  it("turns agent mutations into proposals", async () => {
    const h = await harness();
    const r = await h.registry.invoke("finance.tx.add", { amount: "10" }, h.ctx, {
      caller: "agent",
    });
    expect(r.status).toBe("proposed");
    expect((await h.run<TxListResult>("finance.tx.list")).count).toBe(0);
    expect(h.registry.toolDefinitions("finance").map((t) => t.name)).toContain("finance__tx__add");
  });
});

describe("finance.summary.month", () => {
  it("compares with the previous month up to the same day", async () => {
    const h = await harness({ now: "2026-12-12T18:00:00Z" });
    const add = (at: string, amount: string, kind = "expense", category = "Кафе") =>
      h.run("finance.tx.add", {
        kind,
        amount,
        categoryId: h.cat(category, kind),
        occurredAt: at,
      });
    await add("2026-11-05T10:00:00Z", "1000");
    await add("2026-11-12T20:00:00Z", "500"); // 12 Nov in Kyiv: counted
    await add("2026-11-12T22:30:00Z", "999"); // 13 Nov in Kyiv: after the same day
    await add("2026-11-10T10:00:00Z", "2000", "income", "Зарплата");
    await add("2026-12-03T10:00:00Z", "1200");
    await add("2026-12-10T10:00:00Z", "519");
    await add("2026-12-01T10:00:00Z", "5000", "income", "Зарплата");
    await h.run("finance.tx.add", {
      kind: "transfer",
      amount: "100",
      toAccountId: (await h.run<{ id: string }>("finance.account.add", { name: "Cash" })).id,
      occurredAt: "2026-12-05T10:00:00Z",
    });

    const s = await h.run<MonthSummary>("finance.summary.month");
    expect(s).toMatchObject({
      month: "2026-12",
      baseCurrency: "UAH",
      expenseMinor: 171900,
      incomeMinor: 500000,
      netMinor: 328100,
      count: 4,
      uptoDay: 12,
      previous: {
        month: "2026-11",
        uptoDay: 12,
        expenseMinor: 150000,
        incomeMinor: 200000,
        netMinor: 50000,
        count: 3,
      },
      change: {
        expense: { deltaMinor: 21900, pct: 14.6 },
        income: { deltaMinor: 300000, pct: 150 },
        net: { deltaMinor: 278100, pct: 556.2 },
      },
    });

    const past = await h.run<MonthSummary>("finance.summary.month", { month: "2026-11" });
    expect(past).toMatchObject({ uptoDay: 30, expenseMinor: 249900, count: 4 });
    expect(past.previous).toMatchObject({ month: "2026-10", uptoDay: 30, count: 0 });
    expect(past.change.expense.pct).toBeNull();
  });

  it("clamps the comparison day to the shorter previous month", async () => {
    const h = await harness({ now: "2027-03-31T10:00:00Z" });
    const s = await h.run<MonthSummary>("finance.summary.month");
    expect(s.previous).toMatchObject({ month: "2027-02", uptoDay: 28 });
  });
});

describe("accounts, categories, settings", () => {
  it("edits accounts and guards currency changes", async () => {
    const h = await harness();
    const acc = await h.run<AccountWithBalance>("finance.account.add", {
      name: "Mono",
      openingBalance: "1 000",
    });
    expect(acc).toMatchObject({ currency: "UAH", openingBalanceMinor: 100000 });
    const upd = await h.run<AccountWithBalance>("finance.account.update", {
      id: acc.id,
      currency: "EUR",
      openingBalance: "50",
    });
    expect(upd).toMatchObject({ currency: "EUR", openingBalanceMinor: 5000 });
    await h.run("finance.tx.add", { accountId: acc.id, amount: "1", fxRate: "45" });
    await expect(h.run("finance.account.update", { id: acc.id, currency: "UAH" })).rejects.toThrow(
      /cannot change/,
    );
    await h.run("finance.account.archive", { id: acc.id });
    const visible = await h.run<AccountWithBalance[]>("finance.account.list");
    expect(visible.map((a) => a.name)).not.toContain("Mono");
    const all = await h.run<AccountWithBalance[]>("finance.account.list", {
      includeArchived: true,
    });
    expect(all.find((a) => a.name === "Mono")?.balanceMinor).toBe(4900);
    await expect(
      h.run("finance.tx.add", { accountId: acc.id, amount: "1", fxRate: "45" }),
    ).rejects.toThrow(/archived/);
  });

  it("adds and updates categories", async () => {
    const h = await harness();
    const c = await h.run<Category>("finance.category.add", { name: "Спорт", kind: "expense" });
    expect(c).toMatchObject({ icon: "tag", sort: 10 });
    await expect(h.run("finance.category.add", { name: "Спорт", kind: "expense" })).rejects.toThrow(
      /already exists/,
    );
    await expect(
      h.run("finance.category.add", { name: "x", kind: "expense", colorSlot: 9 }),
    ).rejects.toThrow();
    const sub = await h.run<Category>("finance.category.add", {
      name: "Басейн",
      kind: "expense",
      parentId: c.id,
    });
    expect(sub.parentId).toBe(c.id);
    await expect(
      h.run("finance.category.add", { name: "y", kind: "income", parentId: c.id }),
    ).rejects.toThrow(/expense category/);
    const renamed = await h.run<Category>("finance.category.update", {
      id: c.id,
      name: "Спорт і фітнес",
      colorSlot: 3,
    });
    expect(renamed).toMatchObject({ name: "Спорт і фітнес", colorSlot: 3 });
    await h.run("finance.tx.add", { amount: "1", categoryId: c.id });
    await expect(h.run("finance.category.update", { id: c.id, kind: "income" })).rejects.toThrow(
      /cannot change/,
    );
    await h.run("finance.category.update", { id: c.id, archived: true });
    const names = (await h.run<Category[]>("finance.category.list")).map((x) => x.name);
    expect(names).not.toContain("Спорт і фітнес");
  });

  it("reads and writes settings, newest rev wins", async () => {
    const h = await harness();
    expect(await h.run("finance.settings.get")).toMatchObject({
      baseCurrency: "UAH",
      locale: "uk-UA",
      set: ["baseCurrency", "defaultAccountId"],
    });
    expect(await h.run("finance.settings.set", { key: "locale", value: "en-US" })).toMatchObject({
      locale: "en-US",
    });
    await expect(
      h.run("finance.settings.set", { key: "defaultAccountId", value: "nope" }),
    ).rejects.toThrow(/not found/);
    await expect(
      h.run("finance.settings.set", { key: "baseCurrency", value: "nope!" }),
    ).rejects.toThrow(/Bad value/);
    expect(
      await h.run("finance.settings.set", { key: "baseCurrency", value: "eur" }),
    ).toMatchObject({ baseCurrency: "EUR" });
    await h.run("finance.tx.add", { amount: "1", fxRate: "0.022" });
    await expect(
      h.run("finance.settings.set", { key: "baseCurrency", value: "USD" }),
    ).rejects.toThrow(/cannot change/);

    // A duplicate key synced from another device with a newer rev wins on read.
    await h.store.db.insert(schema.finSetting).values({
      id: "zz",
      createdAt: 1,
      updatedAt: 1,
      rev: "9999999999999-0000-zz",
      deviceId: "phone-1",
      key: "locale",
      value: '"pl-PL"',
    });
    expect(await h.run("finance.settings.get")).toMatchObject({ locale: "pl-PL" });
  });
});

describe("review fixes", () => {
  it("keeps base-currency operations at rate 1", async () => {
    const h = await harness();
    await expect(h.run("finance.tx.add", { amount: "100", fxRate: "2" })).rejects.toThrow(
      /fxRate must be 1/,
    );
    const tx = await h.run<Tx>("finance.tx.add", { amount: "100", fxRate: "1.00" });
    expect(tx).toMatchObject({ amountMinor: 10000, baseAmountMinor: 10000, fxRate: "1" });
    await expect(h.run("finance.tx.update", { id: tx.id, fxRate: "3" })).rejects.toThrow(
      /fxRate must be 1/,
    );
  });

  it.each([
    ["America/New_York", "2025-03-01T23:30", "2025-03-02T04:30:00.000Z", "2025-03-01"],
    ["Europe/Kyiv", "2025-03-01T23:30", "2025-03-01T21:30:00.000Z", "2025-03-01"],
    ["Europe/Kyiv", "2025-07-01 00:15:30", "2025-06-30T21:15:30.000Z", "2025-07-01"],
    ["America/New_York", "2025-03-01", "2025-03-01T17:00:00.000Z", "2025-03-01"],
    ["Europe/Kyiv", "2025-03-01", "2025-03-01T10:00:00.000Z", "2025-03-01"],
    ["America/New_York", "2025-03-02T03:00:00Z", "2025-03-02T03:00:00.000Z", "2025-03-01"],
  ])("reads %s local time %s", async (timeZone, occurredAt, iso, localDate) => {
    const h = await harness({ timeZone });
    const tx = await h.run<Tx>("finance.tx.add", { amount: "1", occurredAt });
    expect(new Date(tx.occurredAt).toISOString()).toBe(iso);
    expect(tx.localDate).toBe(localDate);
  });

  it("rejects malformed dates", async () => {
    const h = await harness();
    for (const occurredAt of ["2025-02-30", "2025-13-01", "yesterday", "2025-03-01T25:00"]) {
      await expect(h.run("finance.tx.add", { amount: "1", occurredAt })).rejects.toThrow(
        /Bad date-time/,
      );
    }
  });

  it("edits operations on archived accounts and categories but adds none there", async () => {
    const h = await harness();
    const cash = await h.run<{ id: string }>("finance.account.add", { name: "Cash" });
    const tx = await h.run<Tx>("finance.tx.add", {
      accountId: cash.id,
      amount: "5",
      categoryId: h.cat("Кафе"),
    });
    const other = await h.run<Tx>("finance.tx.add", { amount: "7", categoryId: h.cat("Кафе") });
    await h.run("finance.account.archive", { id: cash.id });
    await h.run("finance.category.update", { id: h.cat("Кафе"), archived: true });

    const edited = await h.run<Tx>("finance.tx.update", { id: tx.id, note: "x" });
    expect(edited).toMatchObject({ note: "x", accountId: cash.id, categoryId: h.cat("Кафе") });
    await h.run("finance.tx.update", { id: other.id, categoryId: h.cat("Продукти") });
    await expect(h.run("finance.tx.update", { id: other.id, accountId: cash.id })).rejects.toThrow(
      /Cash is archived/,
    );
    await expect(
      h.run("finance.tx.update", { id: other.id, categoryId: h.cat("Кафе") }),
    ).rejects.toThrow(/Кафе is archived/);
    await expect(
      h.run("finance.tx.add", { amount: "1", categoryId: h.cat("Кафе") }),
    ).rejects.toThrow(/Кафе is archived/);
    await expect(
      h.run("finance.tx.add", { kind: "transfer", amount: "1", toAccountId: cash.id }),
    ).rejects.toThrow(/Cash is archived/);
  });

  it("gives setup rows the same ids on every device", async () => {
    const ids = async (h: Awaited<ReturnType<typeof harness>>) => ({
      categories: (await h.store.db.select().from(schema.finCategory).all())
        .map((r) => r.id)
        .sort(),
      accounts: (await h.store.db.select().from(schema.finAccount).all()).map((r) => r.id).sort(),
      settings: (await h.store.db.select().from(schema.finSetting).all())
        .map((r) => `${r.key}=${r.id}`)
        .sort(),
    });
    const a = await harness();
    const b = await harness({ now: "2027-01-05T08:00:00Z" });
    expect(a.store.deviceId).not.toBe(b.store.deviceId);
    const idsA = await ids(a);
    expect(idsA.categories).toHaveLength(15);
    expect(idsA.settings).toHaveLength(2);
    expect(await ids(b)).toEqual(idsA);

    await a.run("finance.setup");
    expect(await ids(a)).toEqual(idsA);
  });

  it("does not resurrect deleted default rows", async () => {
    const h = await harness();
    const cafe = h.cat("Кафе");
    await createRepository(h.store, schema.finCategory).remove(cafe);
    await createRepository(h.store, schema.finAccount).remove(h.setup.defaultAccountId as string);
    const again = await h.run<SetupResult>("finance.setup");
    expect(again).toMatchObject({ createdCategories: 0, createdAccountId: null });
    const names = (await h.run<Category[]>("finance.category.list")).map((c) => c.id);
    expect(names).not.toContain(cafe);
    expect(await h.run<AccountWithBalance[]>("finance.account.list")).toHaveLength(0);
  });

  it("rejects duplicate category names on rename, case-insensitively", async () => {
    const h = await harness();
    const c = await h.run<Category>("finance.category.add", { name: "Спорт", kind: "expense" });
    await expect(h.run("finance.category.update", { id: c.id, name: "кафе" })).rejects.toThrow(
      /Кафе already exists/,
    );
    await expect(h.run("finance.category.add", { name: "СПОРТ", kind: "expense" })).rejects.toThrow(
      /already exists/,
    );
    // Same name in the other kind is fine; renaming to itself is fine.
    await h.run("finance.category.update", { id: c.id, name: "спорт" });
    await h.run("finance.category.add", { name: "Спорт", kind: "income" });
  });

  it("reports the change in basis points too", async () => {
    const h = await harness({ now: "2026-12-12T18:00:00Z" });
    await h.run("finance.tx.add", { amount: "1500", occurredAt: "2026-11-05" });
    await h.run("finance.tx.add", { amount: "1719", occurredAt: "2026-12-05" });
    await h.run("finance.tx.add", { amount: "0.01", occurredAt: "2026-12-06" });
    const s = await h.run<MonthSummary>("finance.summary.month");
    // 171901 / 150000 − 1 = 14.6006…% → 14.6 and 1460 bp
    expect(s.change.expense).toEqual({ deltaMinor: 21901, pct: 14.6, pctBp: 1460 });
  });
});
