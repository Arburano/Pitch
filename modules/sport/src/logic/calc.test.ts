import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  isDate,
  isoWeekday,
  localDateOf,
  weekDates,
  weekStartOf,
} from "./dates";
import { E1RM_MAX_REPS, e1rm, e1rmFactor, effectiveReps, loadForTarget } from "./e1rm";
import { calcPlates, DEFAULT_BAR_G, DEFAULT_PLATES_G, smallestStepG } from "./plates";
import {
  chronological,
  effectiveLoadG,
  isWorkSet,
  type SetLike,
  sessionVolume,
  setVolume,
} from "./sets";
import {
  convertWeight,
  fromCentiUnits,
  fromGrams,
  roundDownToStep,
  roundHalfAway,
  roundToStep,
  toCentiUnits,
  toGrams,
} from "./units";

describe("units", () => {
  it("converts kg and lb to integer grams", () => {
    expect(toGrams(225, "lb")).toBe(102_058);
    expect(toGrams(82.5, "kg")).toBe(82_500);
    expect(toGrams(0.0005, "kg")).toBe(1);
    expect(toGrams(-1.5, "lb")).toBe(-680);
    expect(() => toGrams(Number.NaN, "kg")).toThrow(RangeError);
  });

  it("converts grams back with rounding", () => {
    expect(fromGrams(102_058, "lb")).toBe(225);
    expect(fromGrams(102_058, "kg", 1)).toBe(102.1);
    expect(fromGrams(-1, "kg", 0)).toBe(0);
    expect(convertWeight(100, "kg", "lb")).toBe(220.46);
    expect(convertWeight(45, "lb", "kg", 1)).toBe(20.4);
  });

  it("rounds half away from zero", () => {
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(-2.4)).toBe(-2);
  });

  it("works on centi-units", () => {
    expect(toCentiUnits(102_058, "lb")).toBe(22_500);
    expect(toCentiUnits(1_250, "kg")).toBe(125);
    expect(fromCentiUnits(22_500, "lb")).toBe(102_058);
    expect(fromCentiUnits(125, "kg")).toBe(1_250);
  });

  it("rounds to steps", () => {
    expect(roundDownToStep(83_700, 2_500)).toBe(82_500);
    expect(roundDownToStep(83_700, 0)).toBe(83_700);
    expect(roundToStep(83_700, 2_500)).toBe(82_500);
    expect(roundToStep(83_750, 2_500)).toBe(85_000);
    expect(roundToStep(83_750, -1)).toBe(83_750);
  });
});

describe("e1rm", () => {
  it("uses Epley with RIR", () => {
    expect(e1rm(100_000, 5, 0)).toBe(116_667);
    expect(e1rm(80_000, 8, 1)).toBe(104_000);
    expect(e1rm(100_000, 8)).toBe(126_667);
  });

  it("returns the load for one effective rep", () => {
    expect(e1rm(140_000, 1, 0)).toBe(140_000);
    expect(e1rm(140_000, 1, null, "brzycki")).toBe(140_000);
  });

  it("uses Brzycki on request", () => {
    expect(e1rm(100_000, 5, 0, "brzycki")).toBe(112_500);
    expect(e1rmFactor(10, "brzycki")).toBeCloseTo(36 / 27);
  });

  it("caps at 12 effective reps and rejects bad input", () => {
    expect(E1RM_MAX_REPS).toBe(12);
    expect(e1rm(50_000, 10, 2)).not.toBeNull();
    expect(e1rm(50_000, 10, 3)).toBeNull();
    expect(e1rm(50_000, 15)).toBeNull();
    expect(e1rm(null, 5)).toBeNull();
    expect(e1rm(undefined, 5)).toBeNull();
    expect(e1rm(0, 5)).toBeNull();
    expect(e1rm(50_000, 0)).toBeNull();
    expect(e1rm(50_000, null)).toBeNull();
    expect(e1rm(50_000, 2.5)).toBeNull();
    expect(effectiveReps(5, -2)).toBe(5);
    expect(effectiveReps(undefined)).toBeNull();
  });

  it("inverts the formula", () => {
    expect(loadForTarget(104_000, 8, 1)).toBe(80_000);
    expect(loadForTarget(112_500, 5, 0, "brzycki")).toBe(100_000);
    expect(loadForTarget(100_000, 13)).toBeNull();
    expect(loadForTarget(0, 5)).toBeNull();
    expect(loadForTarget(100_000, 1)).toBe(100_000);
  });
});

const set = (o: Partial<SetLike> & { id: string }): SetLike => ({
  workoutId: "w1",
  exerciseKey: "x",
  kind: "work",
  loadG: 100_000,
  reps: 5,
  rir: null,
  completedAt: 0,
  ...o,
});

describe("sets", () => {
  it("counts work and amrap sets only", () => {
    expect(isWorkSet({ kind: "work" })).toBe(true);
    expect(isWorkSet({ kind: "amrap" })).toBe(true);
    expect(isWorkSet({ kind: "warmup" })).toBe(false);
    expect(isWorkSet({ kind: "drop" })).toBe(false);
  });

  it("adds bodyweight to the load", () => {
    expect(effectiveLoadG({ loadG: null, bodyweightG: null })).toBeNull();
    expect(effectiveLoadG({ loadG: null, bodyweightG: 80_000 })).toBe(80_000);
    expect(effectiveLoadG({ loadG: 10_000, bodyweightG: 80_000 })).toBe(90_000);
    expect(effectiveLoadG({ loadG: 10_000 })).toBe(10_000);
  });

  it("sums the volume of work sets", () => {
    const sets = [
      set({ id: "a" }),
      set({ id: "b", kind: "amrap", reps: 8 }),
      set({ id: "c", kind: "warmup" }),
      set({ id: "d", kind: "drop" }),
      set({ id: "e", reps: null }),
      set({ id: "f", loadG: null }),
    ];
    expect(setVolume(sets[0] as SetLike)).toBe(500_000);
    expect(sessionVolume(sets)).toBe(1_300_000);
  });

  it("orders sets by time, ord and id", () => {
    const sorted = chronological([
      set({ id: "c", completedAt: 2 }),
      set({ id: "b", completedAt: 1, ord: 2 }),
      set({ id: "a", completedAt: 1, ord: 2 }),
      set({ id: "z", completedAt: null, ord: 1 }),
      set({ id: "y", completedAt: 1, ord: 1 }),
    ]);
    expect(sorted.map((s) => s.id)).toEqual(["z", "y", "a", "b", "c"]);
  });
});

describe("plates", () => {
  const kg = DEFAULT_PLATES_G.kg.map((weightG) => ({ weightG }));

  it("loads greedily per side", () => {
    const r = calcPlates(80_000, 20_000, kg);
    expect(r).toMatchObject({ achievedG: 80_000, exact: true, reason: null });
    expect(r.perSide).toEqual([25_000, 5_000]);
    expect(calcPlates(102_500, 20_000, kg).perSide).toEqual([25_000, 15_000, 1_250]);
  });

  it("falls back to the nearest lower load with a reason", () => {
    const r = calcPlates(81_000, 20_000, kg);
    expect(r).toMatchObject({ achievedG: 80_000, exact: false, reason: "rounded_down" });
  });

  it("respects plate counts and disabled plates", () => {
    const limited = [
      { weightG: 20_000, pairs: 1 },
      { weightG: 10_000, pairs: null },
      { weightG: 5_000, enabled: false },
      { weightG: 2_500, pairs: 0 },
    ];
    const r = calcPlates(105_000, 20_000, limited);
    expect(r.perSide).toEqual([20_000, 10_000, 10_000]);
    expect(r).toMatchObject({ achievedG: 100_000, reason: "rounded_down" });
  });

  it("handles loads at or below the bar", () => {
    expect(calcPlates(20_000, 20_000, kg)).toMatchObject({
      perSide: [],
      exact: true,
      reason: null,
    });
    expect(calcPlates(15_000, 20_000, kg)).toMatchObject({
      achievedG: 20_000,
      exact: false,
      reason: "below_bar",
    });
  });

  it("works exactly in pounds", () => {
    const lb = DEFAULT_PLATES_G.lb.map((weightG) => ({ weightG }));
    const r = calcPlates(toGrams(225, "lb"), DEFAULT_BAR_G.lb, lb, "lb");
    expect(r).toMatchObject({ achievedG: 102_058, exact: true });
    expect(r.perSide).toEqual([20_412, 20_412]);
    const odd = calcPlates(toGrams(226, "lb"), DEFAULT_BAR_G.lb, lb, "lb");
    expect(odd.reason).toBe("rounded_down");
    expect(fromGrams(odd.achievedG, "lb")).toBe(225);
  });

  it("finds the smallest step", () => {
    expect(smallestStepG(kg)).toBe(2_500);
    expect(smallestStepG([{ weightG: 5_000, enabled: false }])).toBeNull();
  });
});

describe("dates", () => {
  it("computes local dates in a time zone", () => {
    const ms = Date.parse("2026-12-15T23:30:00Z");
    expect(localDateOf(ms, "Europe/Kyiv")).toBe("2026-12-16");
    expect(localDateOf(ms, "UTC")).toBe("2026-12-15");
  });

  it("validates dates", () => {
    expect(isDate("2026-02-28")).toBe(true);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-2-3")).toBe(false);
  });

  it("does calendar arithmetic", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(isoWeekday("2026-12-14")).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-20", 7)).toBe("2026-12-20");
    expect(weekStartOf("2026-12-16", 7)).toBe("2026-12-13");
    expect(weekDates("2026-12-16")).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
  });
});
