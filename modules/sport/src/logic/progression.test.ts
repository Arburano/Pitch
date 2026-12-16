import { describe, expect, it } from "vitest";
import {
  consecutiveFailures,
  type ItemTarget,
  type SessionResult,
  type SuggestInput,
  sessionMet,
  suggestNext,
  targetRir,
  topLoadG,
  warmupPercents,
  warmupSets,
} from "./progression";

const target: ItemTarget = { sets: 3, repsMin: 6, repsMax: 8, rirMin: 2, rirMax: 3 };

const session = (
  loadG: number | null,
  reps: number[],
  extra: Partial<SessionResult> = {},
  rir: number | null = 2,
): SessionResult => ({
  workoutId: `w${Math.random()}`,
  sets: reps.map((r) => ({ loadG, reps: r, rir })),
  ...extra,
});

const base = (over: Partial<SuggestInput>): SuggestInput => ({
  rule: { type: "double" },
  incrementG: 2_500,
  target,
  sessions: [],
  ...over,
});

describe("helpers", () => {
  it("picks the target RIR", () => {
    expect(targetRir(target)).toBe(2);
    expect(targetRir({ sets: 1, repsMin: 1, repsMax: 1, rirMax: 3 })).toBe(3);
    expect(targetRir({ sets: 1, repsMin: 1, repsMax: 1 })).toBeNull();
  });

  it("finds the top load", () => {
    expect(
      topLoadG([
        { loadG: 50, reps: 1 },
        { loadG: 70, reps: 1 },
        { loadG: null, reps: 1 },
      ]),
    ).toBe(70);
    expect(topLoadG([])).toBeNull();
  });

  it("checks whether a session met the goal", () => {
    expect(sessionMet(session(80_000, [8, 8, 8]), 3, 8, 2)).toBe(true);
    expect(sessionMet(session(80_000, [8, 8]), 3, 8, 2)).toBe(false);
    expect(sessionMet(session(80_000, [8, 8, 7]), 3, 8, 2)).toBe(false);
    expect(sessionMet(session(80_000, [8, 8, 8], {}, 1), 3, 8, 2)).toBe(false);
    expect(sessionMet(session(80_000, [8, 8, 8], {}, null), 3, 8, 2)).toBe(true);
    expect(sessionMet(session(80_000, [8, 8, 8], {}, 0), 3, 8, null)).toBe(true);
    expect(sessionMet(session(80_000, [8, 8, 8]), 3, null, 2)).toBe(false);
    expect(sessionMet({ workoutId: "x", sets: [{ loadG: 1, reps: null }] }, 1, 1, null)).toBe(
      false,
    );
  });

  it("counts consecutive failures at the same load", () => {
    const fails = [
      session(80_000, [5, 5, 5]),
      session(80_000, [5, 5, 4]),
      session(80_000, [6, 6, 6]),
      session(80_000, [5, 5, 5]),
    ];
    expect(consecutiveFailures(fails, 3, 6, 2)).toBe(2);
    expect(consecutiveFailures([session(80_000, [5]), session(77_500, [5])], 1, 6, null)).toBe(1);
    expect(consecutiveFailures([], 3, 6, 2)).toBe(0);
  });
});

describe("suggestNext: first time", () => {
  it("takes the plan load", () => {
    const s = suggestNext(base({ planLoad: { kind: "weight", loadG: 60_000 } }));
    expect(s).toMatchObject({ loadG: 60_000, reps: 6, sets: 3, rir: 2, reason: "plan_load" });
    expect(s.lastLoadG).toBeNull();
  });

  it("uses percent of 1RM whenever the e1RM is known", () => {
    const s = suggestNext(base({ planLoad: { kind: "percent1rm", value: 75 }, e1rmG: 100_000 }));
    expect(s).toMatchObject({ loadG: 75_000, reason: "plan_load" });
    const later = suggestNext(
      base({
        planLoad: { kind: "percent1rm", value: 80 },
        e1rmG: 110_000,
        sessions: [session(80_000, [8, 8, 8])],
      }),
    );
    expect(later).toMatchObject({ loadG: 88_000, reason: "plan_load" });
    expect(suggestNext(base({ planLoad: { kind: "percent1rm", value: 75 } })).reason).toBe(
      "pick_load",
    );
  });

  it("handles bodyweight and unknown loads", () => {
    expect(suggestNext(base({ planLoad: { kind: "bodyweight" } }))).toMatchObject({
      loadG: null,
      bodyweight: true,
      reason: "bodyweight",
    });
    expect(suggestNext(base({}))).toMatchObject({ loadG: null, reason: "pick_load" });
  });
});

describe("suggestNext: double", () => {
  it("adds the increment when every set hits the top of the range", () => {
    const s = suggestNext(base({ sessions: [session(80_000, [8, 8, 8])] }));
    expect(s).toMatchObject({ loadG: 82_500, reps: 6, reason: "increase", lastLoadG: 80_000 });
  });

  it("prefers the rule's own increment", () => {
    const s = suggestNext(
      base({ rule: { type: "double", incrementG: 1_000 }, sessions: [session(20_000, [8, 8, 8])] }),
    );
    expect(s.loadG).toBe(21_000);
  });

  it("holds the load and asks for more reps", () => {
    const s = suggestNext(base({ sessions: [session(80_000, [8, 7, 6])] }));
    expect(s).toMatchObject({ loadG: 80_000, reps: 7, reason: "hold" });
    const capped = suggestNext(base({ sessions: [session(80_000, [8, 8, 8], {}, 0)] }));
    expect(capped).toMatchObject({ reps: 8, reason: "hold" });
  });

  it("keeps bodyweight exercises without a load", () => {
    const s = suggestNext(
      base({ planLoad: { kind: "bodyweight" }, sessions: [session(null, [8, 8, 8])] }),
    );
    expect(s).toMatchObject({ loadG: null, bodyweight: true, reason: "increase" });
  });

  it("rounds through the rounding function", () => {
    const s = suggestNext(
      base({ sessions: [session(80_000, [8, 8, 8])], round: (g) => Math.floor(g / 5_000) * 5_000 }),
    );
    expect(s.loadG).toBe(80_000);
  });

  it("skips deload sessions when reading history", () => {
    const s = suggestNext(
      base({ sessions: [session(70_000, [6, 6], { deload: true }), session(80_000, [8, 8, 8])] }),
    );
    expect(s).toMatchObject({ loadG: 82_500, lastLoadG: 80_000 });
  });
});

describe("suggestNext: linear", () => {
  const rule = { type: "linear" as const, incrementG: 2_500, failAfter: 2, deloadPercent: 10 };

  it("adds the increment when every set hits the bottom of the range", () => {
    const s = suggestNext(base({ rule, sessions: [session(100_000, [6, 6, 6])] }));
    expect(s).toMatchObject({ loadG: 102_500, reason: "increase" });
  });

  it("waits for a new week with every: week", () => {
    const weekly = { ...rule, every: "week" as const };
    const sessions = [session(100_000, [6, 6, 6], { weekKey: "2026-12-14" })];
    expect(
      suggestNext(base({ rule: weekly, sessions, currentWeekKey: "2026-12-14" })),
    ).toMatchObject({ loadG: 100_000, reason: "wait_week" });
    expect(
      suggestNext(base({ rule: weekly, sessions, currentWeekKey: "2026-12-21" })),
    ).toMatchObject({ loadG: 102_500, reason: "increase" });
    expect(suggestNext(base({ rule: weekly, sessions })).reason).toBe("increase");
  });

  it("holds after a failure and deloads after failAfter in a row", () => {
    const one = [session(100_000, [6, 5, 5])];
    expect(suggestNext(base({ rule, sessions: one }))).toMatchObject({
      loadG: 100_000,
      reason: "hold",
    });
    const two = [session(100_000, [6, 5, 5]), session(100_000, [6, 6, 5])];
    expect(suggestNext(base({ rule, sessions: two }))).toMatchObject({
      loadG: 90_000,
      reason: "fail_deload",
    });
  });

  it("uses the default failAfter 3 and 10 %", () => {
    const fails = [1, 2, 3].map(() => session(50_000, [4, 4, 4]));
    const s = suggestNext(base({ rule: { type: "linear" }, sessions: fails }));
    expect(s).toMatchObject({ loadG: 45_000, reason: "fail_deload" });
    expect(
      suggestNext(base({ rule: { type: "linear" }, sessions: fails.slice(0, 2) })).reason,
    ).toBe("hold");
  });

  it("does not deload without a load", () => {
    const fails = [1, 2, 3].map(() => session(null, [4, 4, 4]));
    expect(suggestNext(base({ rule: { type: "linear" }, sessions: fails })).reason).toBe("hold");
  });
});

describe("suggestNext: rir and none", () => {
  it("derives the load from the last e1RM", () => {
    // 80 × 8 @ RIR 2 → e1RM 106 667; target 8 reps @ RIR 2 → 80 000.
    const s = suggestNext(base({ rule: { type: "rir" }, sessions: [session(80_000, [8, 7, 6])] }));
    expect(s).toMatchObject({ loadG: 80_000, reps: 8, reason: "rir_e1rm" });
    const brz = suggestNext(
      base({ rule: { type: "rir" }, formula: "brzycki", sessions: [session(80_000, [8])] }),
    );
    expect(brz.loadG).toBe(80_000);
  });

  it("repeats the last load when no e1RM is possible", () => {
    const s = suggestNext(
      base({ rule: { type: "rir" }, sessions: [session(30_000, [20, 20, 20])] }),
    );
    expect(s).toMatchObject({ loadG: 30_000, reason: "repeat" });
    const noRange = suggestNext(
      base({
        rule: { type: "rir" },
        target: { sets: 3, repsMin: null, repsMax: null },
        sessions: [session(30_000, [5])],
      }),
    );
    expect(noRange).toMatchObject({ reason: "repeat", reps: null });
  });

  it("repeats the last load for none", () => {
    const s = suggestNext(base({ rule: { type: "none" }, sessions: [session(30_000, [10, 9])] }));
    expect(s).toMatchObject({ loadG: 30_000, reps: 8, reason: "repeat" });
    const free = suggestNext(
      base({
        rule: { type: "none" },
        target: { sets: 2, repsMin: null, repsMax: null },
        sessions: [session(null, [10])],
      }),
    );
    expect(free).toMatchObject({ loadG: null, reps: null });
  });
});

describe("suggestNext: block weeks", () => {
  it("pauses progression on deload weeks with factors", () => {
    const s = suggestNext(
      base({
        sessions: [session(80_000, [8, 8, 8])],
        week: { week: 6, deload: true, setsFactor: 0.5, loadFactor: 0.9, rirDelta: 1 },
      }),
    );
    expect(s).toMatchObject({ loadG: 72_000, sets: 2, rir: 3, reason: "deload_week" });
  });

  it("uses default deload factors", () => {
    const s = suggestNext(
      base({ sessions: [session(80_000, [8, 8, 8])], week: { week: 4, deload: true } }),
    );
    expect(s).toMatchObject({ loadG: 72_000, sets: 2, reason: "deload_week" });
    const first = suggestNext(
      base({ planLoad: { kind: "weight", loadG: 50_000 }, week: { week: 1, deload: true } }),
    );
    expect(first).toMatchObject({ loadG: 45_000, reason: "deload_week" });
  });

  it("applies rirDelta on normal weeks and keeps sets ≥ 1", () => {
    const s = suggestNext(
      base({
        target: { sets: 1, repsMin: 5, repsMax: 5, rirMin: 1 },
        sessions: [session(80_000, [5])],
        week: { week: 5, rirDelta: -2, setsFactor: 0.3 },
      }),
    );
    expect(s).toMatchObject({ sets: 1, rir: 0 });
  });
});

describe("warmups", () => {
  it("spreads percentages", () => {
    expect(warmupPercents(0)).toEqual([]);
    expect(warmupPercents(1)).toEqual([60]);
    expect(warmupPercents(2)).toEqual([40, 80]);
    expect(warmupPercents(3)).toEqual([40, 60, 80]);
    expect(warmupPercents(5)).toEqual([40, 50, 60, 70, 80]);
  });

  it("builds warmup sets", () => {
    expect(warmupSets(100_000, 3)).toEqual([
      { percent: 40, loadG: 40_000, reps: 8 },
      { percent: 60, loadG: 60_000, reps: 5 },
      { percent: 80, loadG: 80_000, reps: 3 },
    ]);
    const r = warmupSets(81_000, 1, (g) => Math.floor(g / 2_500) * 2_500);
    expect(r).toEqual([{ percent: 60, loadG: 47_500, reps: 5 }]);
  });
});
