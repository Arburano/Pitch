import { describe, expect, it } from "vitest";
import { arcSegments, cumulative, dailyTotals, niceMax, smoothPath, yBounds } from "./chart";

describe("chart helpers", () => {
  it("draws a smooth path through every point", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([{ x: 0, y: 5 }])).toBe("M0,5");
    const d = smoothPath([
      { x: 0, y: 10 },
      { x: 10, y: 5 },
      { x: 20, y: 0 },
    ]);
    expect(d.startsWith("M0,10 C")).toBe(true);
    expect(d.endsWith(" 20,0")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
  });

  it("keeps flat segments flat (no overshoot)", () => {
    const d = smoothPath([
      { x: 0, y: 4 },
      { x: 10, y: 4 },
      { x: 20, y: 0 },
    ]);
    expect(d.split(" C")[1]).toBe("3.33,4 6.67,4 10,4");
  });

  it("picks nice axis maxima", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(3700)).toBe(4000);
    expect(niceMax(51000)).toBe(60000);
    expect(niceMax(2000)).toBe(2000);
    expect(niceMax(21000)).toBe(25000);
    expect(niceMax(12500)).toBe(15000);
  });

  it("accumulates daily totals", () => {
    const days = [
      { date: "2026-12-03", totals: { expenseMinor: 500, incomeMinor: 0 } },
      { date: "2026-12-01", totals: { expenseMinor: 100, incomeMinor: 900 } },
    ];
    const daily = dailyTotals(days, 4);
    expect(daily).toEqual([100, 0, 500, 0]);
    expect(cumulative(daily)).toEqual([100, 100, 600, 600]);
    expect(dailyTotals(days, 4, "income")).toEqual([900, 0, 0, 0]);
  });

  it("splits a ring into arcs and caps them at the full circle", () => {
    expect(arcSegments([1, 3], 4)).toEqual([
      { start: 0, length: 0.25 },
      { start: 0.25, length: 0.75 },
    ]);
    // Budget ring: spent over the limit fills the circle and no more.
    expect(arcSegments([3, 3], 4).at(-1)).toEqual({ start: 0.75, length: 0.25 });
    expect(arcSegments([1], 0)).toEqual([{ start: 0, length: 1 }]);
  });

  it("bounds the Y axis from zero or around the data", () => {
    expect(yBounds([0, 900])).toEqual([0, 1000]);
    expect(yBounds([-2000, 4000])).toEqual([-2000, 4000]);
    const [lo, hi] = yBounds([100000, 120000], false);
    expect(lo).toBeLessThan(100000);
    expect(lo).toBeGreaterThan(90000);
    expect(hi).toBeGreaterThan(120000);
  });
});
