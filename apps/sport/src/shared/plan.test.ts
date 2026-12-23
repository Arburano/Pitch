import { describe, expect, it } from "vitest";
import { dayMuscles, estimateMinutes, groupItems } from "./plan";

describe("plan summaries", () => {
  it("estimates a day duration from sets, rest and warm-ups", () => {
    const items = [
      { sets: 4, restS: 150, warmupSets: 2, groupLabel: null },
      { sets: 3, restS: 90, warmupSets: 0, groupLabel: null },
    ];
    // 4 × 195 + 2 × 90 + 3 × 135 = 1365 с ≈ 23 хв
    expect(estimateMinutes(items)).toBe(23);
  });

  it("groups superset neighbours only", () => {
    const g = groupItems([
      { id: 1, groupLabel: null },
      { id: 2, groupLabel: "A" },
      { id: 3, groupLabel: "A" },
      { id: 4, groupLabel: "B" },
    ]);
    expect(g.map((x) => x.items.length)).toEqual([1, 2, 1]);
  });

  it("ranks the day's muscles by sets (secondary counts half)", () => {
    const ex = new Map([
      ["bench", { primary: ["chest" as const], secondary: ["triceps" as const, "delts" as const] }],
      ["ohp", { primary: ["delts" as const], secondary: ["triceps" as const] }],
    ]);
    const m = dayMuscles(
      [
        { exerciseKey: "bench", sets: 8 },
        { exerciseKey: "ohp", sets: 3 },
      ],
      ex,
    );
    expect(m.ranked[0]).toBe("chest");
    expect(m.primary).toEqual(["chest", "delts"]);
    expect(m.secondary).toEqual(["triceps"]);
  });
});
