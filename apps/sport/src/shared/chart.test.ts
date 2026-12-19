import { describe, expect, it } from "vitest";
import { axisTicks, monthStarts, niceStep, smoothPath, xTicks, zeroTicks } from "./chart";

describe("chart geometry", () => {
  it("draws a smooth path through the points", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([{ x: 1, y: 2 }])).toBe("M1,2");
    const d = smoothPath([
      { x: 0, y: 10 },
      { x: 10, y: 5 },
      { x: 20, y: 0 },
    ]);
    expect(d.startsWith("M0,10 C")).toBe(true);
    expect(d.endsWith("20,0")).toBe(true);
  });

  it("picks nice steps and covering ticks", () => {
    expect([0.3, 1, 3, 7, 13].map(niceStep)).toEqual([0.5, 1, 5, 10, 20]);
    expect(axisTicks([342, 368])).toEqual([340, 360, 380]);
    expect(axisTicks([90, 104])).toEqual([90, 100, 110]);
    const flat = axisTicks([50, 50]);
    expect(flat[0]).toBeLessThan(50);
    expect(flat.at(-1)).toBeGreaterThan(50);
    expect(axisTicks([])).toEqual([0, 1]);
    expect(zeroTicks(9.2)).toEqual([0, 5, 10]);
  });

  it("thins x labels and finds month starts", () => {
    expect(xTicks(3)).toEqual([0, 1, 2]);
    expect(xTicks(12)).toEqual([0, 4, 7, 11]);
    expect(monthStarts(["2026-09-28", "2026-10-05", "2026-10-12", "2026-11-02"])).toEqual([
      0, 1, 3,
    ]);
    const weeks = Array.from({ length: 12 }, (_, i) =>
      new Date(Date.UTC(2026, 8, 28 + 7 * i)).toISOString().slice(0, 10),
    );
    // Вересень (1 тиждень) не підписується поруч із жовтнем.
    expect(monthStarts(weeks)).toEqual([1, 5, 10]);
  });
});
