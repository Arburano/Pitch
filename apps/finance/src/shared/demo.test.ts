import { describe, expect, it } from "vitest";
import { demoPlan } from "./demo";

describe("demoPlan", () => {
  it("covers the previous month and this month up to today, deterministically", () => {
    const plan = demoPlan("2026-12-12");
    expect(plan).toEqual(demoPlan("2026-12-12"));
    const dates = plan.map((p) => p.date).sort();
    expect(dates[0]).toBe("2026-11-01");
    expect((dates.at(-1) ?? "") <= "2026-12-12").toBe(true);
    expect(plan.some((p) => p.date.startsWith("2026-11-3"))).toBe(true);
    expect(plan.every((p) => Number.isInteger(p.amountMinor) && p.amountMinor > 0)).toBe(true);
    // Зарплата 10-го вже прийшла, фріланс 20-го — ще ні.
    const dec = plan.filter((p) => p.date.startsWith("2026-12") && p.kind === "income");
    expect(dec.map((p) => p.category).sort()).toEqual(["Зарплата", "Кешбек"]);
  });

  it("handles January (previous month in another year)", () => {
    expect(demoPlan("2027-01-03").some((p) => p.date.startsWith("2026-12"))).toBe(true);
  });
});
