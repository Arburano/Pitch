import { describe, expect, it } from "vitest";
import { byCategory, sharePct } from "./aggregate";

describe("byCategory", () => {
  it("sums and sorts by total", () => {
    const out = byCategory([
      { categoryId: "a", baseAmountMinor: 100 },
      { categoryId: "b", baseAmountMinor: 500 },
      { categoryId: "a", baseAmountMinor: 300 },
      { categoryId: null, baseAmountMinor: 50 },
    ]);
    expect(out).toEqual([
      { categoryId: "b", totalMinor: 500, count: 1 },
      { categoryId: "a", totalMinor: 400, count: 2 },
      { categoryId: null, totalMinor: 50, count: 1 },
    ]);
    expect(sharePct(400, 950)).toBe(42);
    expect(sharePct(1, 0)).toBe(0);
  });
});
