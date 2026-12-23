import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type AccountWithBalance,
  addMonthsClamped,
  type Category,
  type ChargeResult,
  type FinanceCtx,
  financeCommands,
  nextChargeAfter,
  occurrencesBetween,
  periodShare,
  type RatesLookup,
  reminderAt,
  type SettleResult,
  type SetupResult,
  type SubDue,
  type SubMonth,
  type Subscription,
  scaleMinor,
  type TxListResult,
  uuidv5,
} from "./index";

async function harness(opts: { now?: string; rates?: RatesLookup } = {}) {
  let now = Date.parse(opts.now ?? "2026-12-12T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: FinanceCtx = {
    store,
    now: () => new Date(now),
    timeZone: "Europe/Kyiv",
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
  const subsCat = cats.find((c) => c.name === "Підписки")?.id as string;
  return {
    ctx,
    run,
    setup,
    subsCat,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

describe("subscription dates", () => {
  it("clamps month ends and leap days", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsClamped("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonthsClamped("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonthsClamped("2026-12-15", 1)).toBe("2027-01-15");
    expect(nextChargeAfter("2028-02-29", "year", 1)).toBe("2029-02-28");
    expect(nextChargeAfter("2026-11-30", "quarter", 1)).toBe("2027-02-28");
    expect(nextChargeAfter("2026-12-28", "week", 2)).toBe("2027-01-11");
  });

  it("projects from the anchor without drifting", () => {
    expect(occurrencesBetween("2026-01-31", "month", 1, "2026-01-01", "2026-04-30")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
    expect(occurrencesBetween("2026-12-03", "week", 1, "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-03",
      "2026-12-10",
      "2026-12-17",
      "2026-12-24",
      "2026-12-31",
    ]);
    expect(occurrencesBetween("2026-06-15", "year", 1, "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("normalises periods to a month with one BigInt rounding", () => {
    // 100 ₴ на тиждень × 52 / 12 = 433,333… → 433,33
    expect(scaleMinor(10_000, "UAH", "UAH", "1", periodShare("week", 1).month)).toBe(43_333);
    expect(scaleMinor(10_000, "UAH", "UAH", "1", periodShare("week", 1).year)).toBe(520_000);
    // 999 ₴ на рік / 12 = 83,25
    expect(scaleMinor(99_900, "UAH", "UAH", "1", periodShare("year", 1).month)).toBe(8_325);
    // $9,99 × 41,37 = 413,2863 → 413,29 ₴ (курс і період — одне округлення)
    expect(scaleMinor(999, "USD", "UAH", "41.37", periodShare("month", 1).month)).toBe(41_329);
    // квартал кожні 2: 300 / 6 = 50
    expect(scaleMinor(30_000, "UAH", "UAH", "1", periodShare("quarter", 2).month)).toBe(5_000);
  });

  it("reminds at 09:00 local time N days before", () => {
    const at = reminderAt({ nextChargeOn: "2026-12-15", remindDaysBefore: 1 }, "Europe/Kyiv");
    expect(new Date(at ?? 0).toISOString()).toBe("2026-12-14T07:00:00.000Z");
    expect(reminderAt({ nextChargeOn: "2026-12-15", remindDaysBefore: -1 }, "Europe/Kyiv")).toBe(
      null,
    );
  });
});

describe("finance.sub", () => {
  it("adds, lists, updates, pauses, resumes and deletes", async () => {
    const h = await harness();
    const sub = await h.run<Subscription>("finance.sub.add", {
      title: "Музика",
      amount: "189",
      categoryId: h.subsCat,
      nextChargeOn: "2026-12-20",
    });
    expect(sub).toMatchObject({
      amountMinor: 18_900,
      currency: "UAH",
      accountId: h.setup.defaultAccountId,
      period: "month",
      every: 1,
      remindDaysBefore: 1,
      active: true,
    });
    const upd = await h.run<Subscription>("finance.sub.update", {
      id: sub.id,
      amount: "199,50",
      period: "week",
      remindDaysBefore: 2,
    });
    expect(upd).toMatchObject({ amountMinor: 19_950, period: "week", remindDaysBefore: 2 });
    await expect(h.run("finance.sub.update", { id: sub.id, currency: "USD" })).rejects.toThrow(
      /amount/,
    );
    await h.run("finance.sub.pause", { id: sub.id });
    expect((await h.run<Subscription[]>("finance.sub.list", { active: true })).length).toBe(0);
    // Пауза минула через дату списання — ці тижні не списуються.
    h.setNow("2027-01-05T10:00:00Z");
    const resumed = await h.run<Subscription>("finance.sub.resume", { id: sub.id });
    expect(resumed).toMatchObject({ active: true, nextChargeOn: "2027-01-10" });
    await h.run("finance.sub.delete", { id: sub.id });
    expect(await h.run<Subscription[]>("finance.sub.list")).toEqual([]);
    await expect(h.run("finance.sub.get", { id: sub.id })).rejects.toThrow(/not found/);
  });

  it("rejects bad input", async () => {
    const h = await harness();
    await expect(
      h.run("finance.sub.add", { title: "X", amount: "0", nextChargeOn: "2026-12-20" }),
    ).rejects.toThrow();
    await expect(
      h.run("finance.sub.add", { title: "X", amount: "10", nextChargeOn: "2026-02-30" }),
    ).rejects.toThrow();
    const cats = await h.run<Category[]>("finance.category.list", {});
    const income = cats.find((c) => c.kind === "income")?.id;
    await expect(
      h.run("finance.sub.add", { title: "X", amount: "10", categoryId: income }),
    ).rejects.toThrow(/expense/);
  });

  it("charges idempotently with a deterministic id and advances the date", async () => {
    const h = await harness();
    const sub = await h.run<Subscription>("finance.sub.add", {
      title: "Хмара",
      amount: "49",
      categoryId: h.subsCat,
      nextChargeOn: "2026-12-12",
    });
    const r = await h.run<ChargeResult>("finance.sub.charge", { id: sub.id });
    expect(r).toMatchObject({ date: "2026-12-12", created: true, nextChargeOn: "2027-01-12" });
    expect(r.tx?.id).toBe(await uuidv5(`fin:sub:${sub.id}:2026-12-12`));
    expect(r.tx).toMatchObject({
      kind: "expense",
      amountMinor: 4_900,
      subscriptionId: sub.id,
      categoryId: h.subsCat,
      localDate: "2026-12-12",
      title: "Хмара",
    });
    // Другий пристрій (той самий стан до синку) — та сама операція, без дубля.
    await h.run("finance.sub.update", { id: sub.id, nextChargeOn: "2026-12-12" });
    const again = await h.run<ChargeResult>("finance.sub.charge", { id: sub.id });
    expect(again).toMatchObject({ created: false, nextChargeOn: "2027-01-12" });
    const list = await h.run<TxListResult>("finance.tx.list", { month: "2026-12" });
    expect(list.count).toBe(1);
    // Видалена операція не воскресає.
    await h.run("finance.tx.delete", { id: r.tx?.id });
    await h.run("finance.sub.update", { id: sub.id, nextChargeOn: "2026-12-12" });
    const third = await h.run<ChargeResult>("finance.sub.charge", { id: sub.id });
    expect(third).toMatchObject({ created: false, tx: null });
  });

  it("settles missed charges with month-end clamping and skips paused", async () => {
    const h = await harness({ now: "2026-04-02T10:00:00Z" });
    const sub = await h.run<Subscription>("finance.sub.add", {
      title: "Оренда сховища",
      amount: "300",
      nextChargeOn: "2026-01-31",
    });
    const paused = await h.run<Subscription>("finance.sub.add", {
      title: "Пауза",
      amount: "100",
      nextChargeOn: "2026-02-01",
      active: false,
    });
    const r = await h.run<SettleResult>("finance.sub.settle");
    expect(r.failed).toEqual([]);
    expect(r.charged.map((c) => c.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-28"]);
    expect(r.charged.every((c) => c.created && c.tx?.subscriptionId === sub.id)).toBe(true);
    expect((await h.run<Subscription>("finance.sub.get", { id: sub.id })).nextChargeOn).toBe(
      "2026-04-28",
    );
    expect((await h.run<Subscription>("finance.sub.get", { id: paused.id })).nextChargeOn).toBe(
      "2026-02-01",
    );
    const again = await h.run<SettleResult>("finance.sub.settle");
    expect(again.charged).toEqual([]);
  });

  it("converts a foreign-currency subscription into the account currency", async () => {
    const rates: RatesLookup = async (from, to) =>
      from === "USD" && to === "UAH" ? "41.37" : null;
    const h = await harness({ rates });
    const sub = await h.run<Subscription>("finance.sub.add", {
      title: "Кіно",
      amount: "9.99",
      currency: "USD",
      nextChargeOn: "2026-12-12",
    });
    const r = await h.run<ChargeResult>("finance.sub.charge", { id: sub.id });
    expect(r.tx).toMatchObject({
      currency: "UAH",
      amountMinor: 41_329,
      baseAmountMinor: 41_329,
      note: "9.99 USD",
    });
  });

  it("reports a missing rate in settle instead of failing", async () => {
    const h = await harness();
    const sub = await h.run<Subscription>("finance.sub.add", {
      title: "Кіно",
      amount: "9.99",
      currency: "USD",
      nextChargeOn: "2026-12-10",
    });
    const r = await h.run<SettleResult>("finance.sub.settle");
    expect(r.charged).toEqual([]);
    expect(r.failed).toEqual([
      expect.objectContaining({ subscriptionId: sub.id, date: "2026-12-10" }),
    ]);
    const manual = await h.run<ChargeResult>("finance.sub.charge", { id: sub.id, amount: "415" });
    expect(manual.tx).toMatchObject({ amountMinor: 41_500, note: "9.99 USD" });
  });

  it("builds the month: totals, calendar days and badges", async () => {
    const rates: RatesLookup = async (from, to) => (from === "USD" && to === "UAH" ? "40" : null);
    const h = await harness({ rates });
    const add = (input: Record<string, unknown>) =>
      h.run<Subscription>("finance.sub.add", { categoryId: h.subsCat, ...input });
    await add({ title: "Сьогодні", amount: "189", nextChargeOn: "2026-12-12" });
    await add({ title: "Завтра", amount: "49", nextChargeOn: "2026-12-13" });
    await add({ title: "Тиждень", amount: "100", period: "week", nextChargeOn: "2026-12-03" });
    await add({ title: "Рік", amount: "1200", period: "year", nextChargeOn: "2027-03-01" });
    await add({ title: "Долар", amount: "10", currency: "USD", nextChargeOn: "2026-12-20" });
    await add({ title: "Пауза", amount: "500", active: false, nextChargeOn: "2026-12-15" });
    await h.run("finance.sub.settle");
    const m = await h.run<SubMonth>("finance.sub.month", { month: "2026-12" });
    // 189 + 49 + 433,33 + 100 + 400 = 1171,33
    expect(m).toMatchObject({ count: 5, unconverted: 0, monthlyMinor: 117_133 });
    expect(m.yearlyMinor).toBe(18_900 * 12 + 4_900 * 12 + 520_000 + 120_000 + 40_000 * 12);
    expect(m.days.map((d) => d.date)).toEqual([
      "2026-12-03",
      "2026-12-10",
      "2026-12-12",
      "2026-12-13",
      "2026-12-17",
      "2026-12-20",
      "2026-12-24",
      "2026-12-31",
    ]);
    const row = (title: string) => m.rows.find((r) => r.title === title);
    expect(row("Тиждень")?.charged).toEqual(["2026-12-03", "2026-12-10"]);
    expect(row("Тиждень")?.dates).toHaveLength(5);
    expect(row("Сьогодні")).toMatchObject({ badge: "today", charged: [] });
    expect(row("Завтра")?.badge).toBe("tomorrow");
    expect(row("Пауза")).toMatchObject({ badge: "paused", dates: [] });
    expect(m.rows.at(-1)?.title).toBe("Пауза");
    expect(row("Долар")).toMatchObject({ baseAmountMinor: 40_000, monthlyBaseMinor: 40_000 });

    const due = await h.run<SubDue>("finance.sub.due", { days: 1 });
    expect(due.charges.map((c) => c.title)).toEqual(["Сьогодні", "Завтра"]);
    expect(due.reminders.map((c) => c.title)).toEqual(["Сьогодні", "Завтра"]);
    const week = await h.run<SubDue>("finance.sub.due", { days: 8 });
    expect(week.charges.map((c) => c.title)).toEqual(["Сьогодні", "Завтра", "Тиждень", "Долар"]);
    // З includeToday сьогоднішнє теж записується.
    const now = await h.run<SettleResult>("finance.sub.settle", { includeToday: true });
    expect(now.charged.map((c) => c.date)).toEqual(["2026-12-12"]);
  });

  it("counts subscriptions without a rate as unconverted", async () => {
    const h = await harness();
    await h.run("finance.sub.add", { title: "A", amount: "10", currency: "EUR" });
    const m = await h.run<SubMonth>("finance.sub.month", {});
    expect(m).toMatchObject({ count: 1, unconverted: 1, monthlyMinor: 0 });
    expect(m.rows[0]?.baseAmountMinor).toBeNull();
  });

  it("turns agent changes into proposals", async () => {
    const h = await harness();
    const registry = new Registry(financeCommands);
    const r = await registry.invoke("finance.sub.add", { title: "A", amount: "1" }, h.ctx, {
      caller: "agent",
    });
    expect(r.status).toBe("proposed");
    const accounts = await h.run<AccountWithBalance[]>("finance.account.list");
    expect(accounts).toHaveLength(1);
  });
});
