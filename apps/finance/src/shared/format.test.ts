import { describe, expect, it } from "vitest";
import {
  bpPercent,
  changeLine,
  compareParams,
  dayHeading,
  expenseMoney,
  money,
  monthGenitive,
  monthTitle,
  percent,
  shiftMonth,
  wholeMoney,
} from "./format";

const nbsp = (s: string) => s.replace(/[  ]/g, " ");

describe("format", () => {
  it("formats money in uk-UA without float", () => {
    expect(nbsp(money(2852000, "UAH"))).toBe("28 520 ₴");
    expect(nbsp(money(12550, "UAH"))).toBe("125,50 ₴");
    expect(nbsp(expenseMoney(67800, "UAH"))).toBe("−678 ₴");
  });

  it("builds the change line with sign and one decimal", () => {
    const line = changeLine({ deltaMinor: 364000, pct: 14.6, pctBp: 1460 }, "UAH");
    expect(nbsp(line)).toBe("+3 640 ₴ · +14,6%");
    expect(percent({ deltaMinor: -5, pct: -2.5, pctBp: -250 })).toBe("−2,5%");
    expect(percent({ deltaMinor: 10, pct: null, pctBp: null })).toBeNull();
    expect(nbsp(changeLine({ deltaMinor: 10000, pct: null, pctBp: null }, "UAH"))).toBe("+100 ₴");
  });

  it("names months", () => {
    expect(monthTitle("2026-12", "uk")).toBe("грудень 2026");
    expect(monthTitle("2026-12", "en")).toBe("December 2026");
    expect(monthGenitive("2026-11", "uk")).toBe("листопада");
    expect(monthGenitive("2026-11", "en")).toBe("November");
  });

  it("shifts months across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("knows when the comparison covers the full previous month", () => {
    expect(compareParams("2026-11", 12)).toEqual({ full: false, day: 12 });
    expect(compareParams("2026-11", 30)).toEqual({ full: true, day: 30 });
  });

  it("labels days", () => {
    const words = { today: "Сьогодні", yesterday: "Вчора" };
    expect(dayHeading("2026-12-12", "2026-12-12", "uk", words).lead).toBe("Сьогодні");
    expect(dayHeading("2026-12-11", "2026-12-12", "uk", words).lead).toBe("Вчора");
    expect(dayHeading("2026-12-10", "2026-12-12", "uk", words).lead).toBe("Чт");
    expect(dayHeading("2026-12-10", "2026-12-12", "en", words)).toEqual({
      lead: "Thu",
      date: "10 Dec",
    });
  });

  it("truncates to whole units and formats basis points", () => {
    expect(nbsp(wholeMoney(120017, "UAH"))).toBe("1 200 ₴");
    expect(nbsp(wholeMoney(-150, "UAH"))).toBe("-2 ₴");
    expect(bpPercent(3449)).toBe("34%");
    expect(bpPercent(10600)).toBe("106%");
  });
});
