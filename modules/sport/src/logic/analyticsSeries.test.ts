import { describe, expect, it } from "vitest";
import {
  bestSet,
  metricSeries,
  pickStrengthLifts,
  rangeStart,
  repRecords,
  seriesChange,
  sessionMetric,
  strengthSeries,
  volumeLevel,
  weekStarts,
} from "./analytics";
import { e1rm } from "./e1rm";
import type { SetLike } from "./sets";

let n = 0;
const s = (o: Partial<SetLike>): SetLike => ({
  id: `s${++n}`,
  workoutId: "w1",
  exerciseKey: "bench",
  kind: "work",
  loadG: 80_000,
  reps: 8,
  rir: 0,
  completedAt: n,
  ...o,
});
const dates: Record<string, string> = {
  w1: "2026-12-01",
  w2: "2026-12-08",
  w3: "2026-12-15",
  w4: "2026-12-22",
};
const dateOf = (id: string) => dates[id];

describe("ranges", () => {
  it("starts ranges on week boundaries", () => {
    expect(rangeStart("4w", "2026-12-16")).toBe("2026-11-23");
    expect(rangeStart("12w", "2026-12-16")).toBe("2026-09-28");
    expect(rangeStart("year", "2026-12-16", 7)).toBe("2025-12-21");
    expect(rangeStart("all", "2026-12-16")).toBeNull();
    expect(weekStarts("2026-12-02", "2026-12-16")).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
  });
});

describe("session metrics", () => {
  const sets = [
    s({ kind: "warmup", loadG: 120_000, reps: 3 }),
    s({ loadG: 80_000, reps: 8, rir: 1 }),
    s({ loadG: 85_000, reps: 5 }),
    s({ loadG: 85_000, reps: 6 }),
    s({ kind: "drop", loadG: 60_000, reps: 15 }),
    s({ loadG: 50_000, reps: 14 }),
  ];
  it("picks the best value per metric without warmups and drops", () => {
    expect(sessionMetric(sets, "e1rm")).toMatchObject({ value: e1rm(80_000, 8, 1) });
    expect(sessionMetric(sets, "best")).toMatchObject({ value: 85_000, set: { reps: 6 } });
    expect(sessionMetric(sets, "reps")).toMatchObject({ value: 14, set: { loadG: 50_000 } });
    expect(sessionMetric(sets, "volume")?.value).toBe(
      80_000 * 8 + 85_000 * 5 + 85_000 * 6 + 50_000 * 14,
    );
    expect(sessionMetric([s({ kind: "warmup" })], "e1rm")).toBeNull();
    expect(sessionMetric([s({ reps: 20 })], "e1rm")).toBeNull();
  });

  it("orders workouts by date and marks PRs of the metric kind", () => {
    const list = [
      s({ workoutId: "w2", loadG: 85_000 }),
      s({ workoutId: "w1", loadG: 80_000 }),
      s({ workoutId: "unknown", loadG: 300_000 }),
    ];
    const pts = metricSeries(list, dateOf, "best", [
      { kind: "load", workoutId: "w2" },
      { kind: "e1rm", workoutId: "w1" },
    ]);
    expect(pts.map((p) => [p.date, p.value, p.pr])).toEqual([
      ["2026-12-01", 80_000, false],
      ["2026-12-08", 85_000, true],
    ]);
  });

  it("builds rep records and the best set", () => {
    const list = [
      s({ workoutId: "w1", loadG: 100_000, reps: 1 }),
      s({ workoutId: "w2", loadG: 90_000, reps: 3 }),
      s({ workoutId: "w3", loadG: 80_000, reps: 8 }),
    ];
    expect(repRecords(list, dateOf).map((r) => [r.reps, r.loadG, r.date])).toEqual([
      [1, 100_000, "2026-12-01"],
      [3, 90_000, "2026-12-08"],
      [5, 80_000, "2026-12-15"],
      [8, 80_000, "2026-12-15"],
      [10, null, null],
    ]);
    expect(bestSet(list)).toMatchObject({ loadG: 80_000, workoutId: "w3" });
    expect(bestSet([s({ loadG: 20_000, reps: 20 })])).toMatchObject({ loadG: 20_000, e1rmG: null });
    expect(bestSet([])).toBeNull();
  });
});

describe("strength and levels", () => {
  it("sums carried-forward weekly e1RM once every lift has a value", () => {
    const list = [
      s({ exerciseKey: "a", workoutId: "w1", loadG: 100_000, reps: 1 }),
      s({ exerciseKey: "b", workoutId: "w2", loadG: 50_000, reps: 1 }),
      s({ exerciseKey: "a", workoutId: "w3", loadG: 110_000, reps: 1 }),
      // Легкий тиждень — без провалу (найкраще за 4 тижні).
      s({ exerciseKey: "a", workoutId: "w4", loadG: 90_000, reps: 1 }),
    ];
    const weekOf = (x: SetLike) => dateOf(x.workoutId) ?? null;
    const weeks = ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22"];
    expect(strengthSeries(list, ["a", "b"], weekOf, weeks).map((p) => p.valueG)).toEqual([
      null,
      150_000,
      160_000,
      160_000,
    ]);
    expect(strengthSeries(list, [], weekOf, weeks).every((p) => p.valueG === null)).toBe(true);
    expect(seriesChange([null, 150_000, 160_000])).toBe(10_000);
    expect(seriesChange([1])).toBeNull();
  });

  it("picks the most used lift per group", () => {
    const counts = new Map([
      ["b1", 3],
      ["b2", 9],
      ["s1", 4],
    ]);
    expect(pickStrengthLifts(counts, [["b1", "b2"], ["s1", "s2"], ["d1"]])).toEqual(["b2", "s1"]);
  });

  it("steps volume heat 0-4", () => {
    expect([0, 1, 25, 26, 50, 75, 100].map((v) => volumeLevel(v, 100))).toEqual([
      0, 1, 1, 2, 2, 3, 4,
    ]);
    expect(volumeLevel(5, 0)).toBe(0);
  });
});
