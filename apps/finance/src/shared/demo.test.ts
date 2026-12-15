import { describe, expect, it } from "vitest";
import { DEMO_SUBS, demoBudgets, demoPlan } from "./demo";

describe("demoPlan", () => {
  it("covers five full months and this month up to today, deterministically", () => {
    const plan = demoPlan("2026-12-12");
    expect(plan).toEqual(demoPlan("2026-12-12"));
    const dates = plan.map((p) => p.date).sort();
    expect(dates[0]).toBe("2026-07-01");
    expect((dates.at(-1) ?? "") <= "2026-12-12").toBe(true);
    expect(plan.some((p) => p.date.startsWith("2026-11-3"))).toBe(true);
    expect(plan.every((p) => Number.isInteger(p.amountMinor) && p.amountMinor > 0)).toBe(true);
    // Зарплата 10-го вже прийшла, фріланс 20-го — ще ні.
    const dec = plan.filter((p) => p.date.startsWith("2026-12") && p.kind === "income");
    expect(dec.map((p) => p.category).sort()).toEqual(["Зарплата", "Кешбек"]);
    // Кешем — лише останні два місяці.
    expect(plan.filter((p) => p.account === "cash").every((p) => p.date >= "2026-11")).toBe(true);
  });

  it("grows café spending over the months", () => {
    const plan = demoPlan("2026-12-31");
    const cafe = (m: string) =>
      plan
        .filter((p) => p.category === "Кафе" && p.date.startsWith(m))
        .reduce((a, p) => a + p.amountMinor, 0);
    expect(cafe("2026-12")).toBeGreaterThan(cafe("2026-07"));
  });

  it("handles January (previous months in another year)", () => {
    expect(demoPlan("2027-01-03").some((p) => p.date.startsWith("2026-08"))).toBe(true);
    expect(demoPlan("2027-01-03", 2).some((p) => p.date.startsWith("2026-11"))).toBe(false);
  });

  it("sets budgets for the first, a recent and the current month", () => {
    const b = demoBudgets("2026-12-12");
    expect(b.map((x) => x.month)).toEqual(["2026-07", "2026-10", "2026-12"]);
    expect(b.every((x) => Number.isInteger(x.totalMinor))).toBe(true);
  });
});

describe("DEMO_SUBS", () => {
  it("covers the cases the screen shows", () => {
    expect(DEMO_SUBS.length).toBeGreaterThanOrEqual(6);
    expect(DEMO_SUBS.length).toBeLessThanOrEqual(8);
    expect(DEMO_SUBS.some((s) => s.currency === "USD")).toBe(true);
    expect(DEMO_SUBS.some((s) => s.period === "week")).toBe(true);
    expect(DEMO_SUBS.some((s) => s.period === "year")).toBe(true);
    expect(DEMO_SUBS.some((s) => s.active === false)).toBe(true);
    expect(DEMO_SUBS.every((s) => Number.isInteger(s.amountMinor) && s.amountMinor > 0)).toBe(true);
  });
});
