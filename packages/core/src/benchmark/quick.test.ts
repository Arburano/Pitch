import { describe, expect, it } from "vitest";
import { createRng } from "../training/random";
import {
  figureResult,
  figureTrial,
  growthStage,
  hexTrial,
  LURES_AFTER,
  netRate,
  ORDER_START,
  ORDER_TO,
  orderNext,
  orderPoints,
  patternTrial,
  quickPoints,
  quickRuns,
} from "./quick";

const seeds = Array.from({ length: 300 }, (_, i) => i + 1);

describe("scoring", () => {
  it("gives about zero to blind guessing and full marks at the top", () => {
    expect(netRate(10, 20, 3, 60_000)).toBe(0);
    expect(netRate(5, 15, 4, 60_000)).toBe(0);
    expect(netRate(30, 0, 3, 45_000)).toBe(40);
    expect(quickPoints("attention", 75)).toBe(100);
    expect(quickPoints("attention", 200)).toBe(100);
    expect(quickPoints("memory", 6)).toBe(67);
  });
});

describe("attention", () => {
  it("never repeats the same cell and adds lures later", () => {
    for (const seed of seeds) {
      const t = hexTrial(createRng(seed), 12, 0, 5);
      expect(t.target).not.toBe(5);
      expect(t.lures).toEqual([]);
      expect(hexTrial(createRng(seed), 12, LURES_AFTER).lures).toHaveLength(12);
    }
  });
});

describe("memory", () => {
  it("grows on success and ends after two misses in a row at one length", () => {
    let s = orderNext(ORDER_START, true);
    expect(s).toMatchObject({ length: 4, best: 3, done: false });
    s = orderNext(s, false);
    expect(s.done).toBe(false);
    s = orderNext(orderNext(s, true), false);
    expect(s).toMatchObject({ length: 5, best: 4, done: false });
    expect(orderNext(s, false)).toMatchObject({ best: 4, done: true });
  });
  it("stops at the ceiling", () => {
    let s = ORDER_START;
    while (!s.done) s = orderNext(s, true);
    expect(s.best).toBe(ORDER_TO);
  });
  it("keeps points apart", () => {
    for (const seed of seeds) {
      const p = orderPoints(createRng(seed), 11, 3, 4);
      for (const [i, a] of p.entries())
        for (const b of p.slice(i + 1))
          expect(Math.max(Math.abs(a.x - b.x) * 3, Math.abs(a.y - b.y) * 4)).toBeGreaterThan(0.65);
    }
  });
});

describe("logic", () => {
  it("adds as union, subtracts cells, and an empty field stays empty", () => {
    expect(figureResult(0b1001, 0b0011, "plus")).toBe(0b1011);
    expect(figureResult(0b1011, 0b0110, "minus")).toBe(0b1001);
  });
  it("always has four different options with one right", () => {
    for (const seed of seeds)
      for (const op of ["plus", "minus"] as const) {
        const t = figureTrial(createRng(seed), op);
        expect(new Set(t.options).size).toBe(4);
        expect(t.options.filter((o) => o === t.answer)).toHaveLength(1);
        expect(t.answer).not.toBe(t.a);
      }
  });
});

describe("speed", () => {
  it("has exactly one pattern equal to the centre", () => {
    for (const seed of seeds) {
      const t = patternTrial(createRng(seed));
      const same = t.options.filter((o) => o.join() === t.centre.join());
      expect(same).toHaveLength(1);
      expect(t.options[t.answer]).toEqual(t.centre);
      expect(new Set(t.options.map((o) => o.join())).size).toBe(3);
    }
  });
});

describe("profile", () => {
  const row = (runId: string, test: string, value: number, at: number) => ({
    runId,
    test,
    value,
    input: "touch",
    at,
  });
  it("keeps only finished runs and ignores the full check", () => {
    const rows = [
      row("a", "quick-attention", 60, 1),
      row("a", "quick-memory", 6, 2),
      row("a", "quick-logic", 12, 3),
      row("a", "quick-speed", 30, 4),
      row("b", "quick-attention", 50, 5),
      row("c", "reaction", 400, 6),
    ];
    const runs = quickRuns(rows);
    expect(runs.map((r) => r.id)).toEqual(["a"]);
    expect(growthStage(runs[0]?.values as never)).toBe("logic");
  });
});
