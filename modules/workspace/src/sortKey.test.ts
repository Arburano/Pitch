import { describe, expect, it } from "vitest";
import { isSortKey, keyBetween, spreadKeys } from "./sortKey";

describe("sort keys", () => {
  it("finds a key strictly between two keys", () => {
    for (const [a, b] of [
      ["", null],
      ["", "1"],
      ["a", "b"],
      ["a", "a1"],
      ["az", "b"],
      ["1", null],
      ["zz", null],
    ] as const) {
      const k = keyBetween(a, b) as string;
      expect(isSortKey(k)).toBe(true);
      expect(k > a).toBe(true);
      if (b !== null) expect(k < b).toBe(true);
      // Той самий порядок і для localeCompare (так сортує UI).
      expect(k.localeCompare(a)).toBe(1);
      if (b !== null) expect(k.localeCompare(b)).toBe(-1);
    }
  });

  it("refuses unordered or invalid bounds", () => {
    expect(keyBetween("b", "a")).toBeNull();
    expect(keyBetween("a", "a")).toBeNull();
    expect(keyBetween("", "")).toBeNull();
    expect(keyBetween("a0", null)).toBeNull();
    expect(keyBetween("A", null)).toBeNull();
  });

  it("spreads keys evenly and in order", () => {
    for (const n of [1, 2, 17, 40, 700, 2000]) {
      const keys = spreadKeys(n);
      expect(keys).toHaveLength(n);
      expect(keys.every(isSortKey)).toBe(true);
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(n);
    }
  });
});
