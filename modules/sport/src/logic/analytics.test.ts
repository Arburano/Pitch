import { describe, expect, it } from "vitest";
import { bucketWeeks, consistency, isWeekDone } from "./consistency";
import { heatLevel, muscleHeat, RECOVERY_WINDOW_MS, setsInWindow, setsPerMuscle } from "./muscles";
import { detectSetPrs, detectVolumePr, exerciseBests, prEvents } from "./prs";
import { blockWeek, resolveToday, type ScheduleHistory } from "./schedule";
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

describe("detectSetPrs", () => {
  it("treats the first set as a baseline", () => {
    expect(detectSetPrs([], s({}))).toEqual([]);
    expect(detectSetPrs([s({ kind: "warmup" })], s({}))).toEqual([]);
  });

  it("finds e1RM, load and reps-at-load records", () => {
    const prev = [s({ loadG: 80_000, reps: 8 }), s({ loadG: 85_000, reps: 5 })];
    const hits = detectSetPrs(prev, s({ loadG: 85_000, reps: 7 }));
    expect(hits.map((h) => h.kind)).toEqual(["e1rm", "reps"]);
    expect(hits[1]).toMatchObject({ value: 7, previous: 5, loadG: 85_000 });
    const heavy = detectSetPrs(prev, s({ loadG: 90_000, reps: 1 }));
    expect(heavy.map((h) => h.kind)).toEqual(["load"]);
    expect(heavy[0]).toMatchObject({ value: 90_000, previous: 85_000 });
  });

  it("ignores warmups, drops, other exercises and the set itself", () => {
    const prev = [s({ loadG: 80_000, reps: 8 })];
    expect(detectSetPrs(prev, s({ kind: "warmup", loadG: 200_000 }))).toEqual([]);
    expect(detectSetPrs(prev, s({ kind: "drop", loadG: 200_000 }))).toEqual([]);
    expect(detectSetPrs(prev, s({ exerciseKey: "squat", loadG: 200_000 }))).toEqual([]);
    const self = s({ loadG: 100_000 });
    expect(detectSetPrs([self], self)).toEqual([]);
    expect(detectSetPrs(prev, s({ reps: 0 }))).toEqual([]);
  });

  it("uses the formula and skips e1RM above 12 reps", () => {
    const prev = [s({ loadG: 40_000, reps: 15 })];
    const hits = detectSetPrs(prev, s({ loadG: 40_000, reps: 16 }), "brzycki");
    expect(hits.map((h) => h.kind)).toEqual(["reps"]);
    const brz = detectSetPrs(
      [s({ loadG: 80_000, reps: 5 })],
      s({ loadG: 80_000, reps: 6 }),
      "brzycki",
    );
    expect(brz.map((h) => h.kind)).toEqual(["e1rm", "reps"]);
  });

  it("counts bodyweight in the load", () => {
    const prev = [s({ loadG: 0, bodyweightG: 80_000, reps: 10 })];
    const hits = detectSetPrs(prev, s({ loadG: 5_000, bodyweightG: 80_000, reps: 6 }));
    expect(hits.map((h) => h.kind)).toContain("load");
  });
});

describe("volume and events", () => {
  it("detects a session volume record", () => {
    const prev = [s({ workoutId: "a", reps: 5 }), s({ workoutId: "b", reps: 6 })];
    const cur = [s({ workoutId: "c", reps: 4 }), s({ workoutId: "c", reps: 4 })];
    expect(detectVolumePr(prev, cur)).toMatchObject({
      kind: "volume",
      value: 640_000,
      previous: 480_000,
    });
    expect(detectVolumePr([], cur)).toBeNull();
    expect(detectVolumePr(prev, [s({ kind: "warmup" })])).toBeNull();
    expect(detectVolumePr([s({ workoutId: "a", kind: "drop" })], cur)).toBeNull();
  });

  it("lists records chronologically per workout", () => {
    const sets = [
      s({ workoutId: "a", loadG: 80_000, reps: 8 }),
      s({ workoutId: "a", loadG: 80_000, reps: 8 }),
      s({ workoutId: "b", loadG: 82_500, reps: 8 }),
      s({ workoutId: "b", loadG: 82_500, reps: 8 }),
      s({ workoutId: "b", exerciseKey: "squat", loadG: 100_000, reps: 5 }),
    ];
    const events = prEvents(sets);
    expect(events.map((e) => `${e.workoutId}:${e.kind}`)).toEqual(["b:e1rm", "b:load", "b:volume"]);
    expect(events.find((e) => e.kind === "volume")?.setId).toBeNull();
  });

  it("collects the best results per exercise", () => {
    const sets = [
      s({ workoutId: "a", loadG: 80_000, reps: 8 }),
      s({ workoutId: "a", loadG: 80_000, reps: 8 }),
      s({ workoutId: "b", loadG: 90_000, reps: 3 }),
      s({ workoutId: "b", loadG: 50_000, reps: 20 }),
      s({ workoutId: "b", kind: "warmup", loadG: 200_000 }),
    ];
    const b = exerciseBests(sets).get("bench");
    expect(b).toMatchObject({
      e1rmG: 101_333,
      maxLoadG: 90_000,
      maxReps: 20,
      bestVolume: 1_280_000,
      bestVolumeWorkoutId: "a",
    });
    expect(exerciseBests([s({ loadG: 40_000, reps: 20 })]).get("bench")?.e1rmG).toBeNull();
  });
});

const muscles = (key: string) =>
  ({
    bench: { primary: ["chest"], secondary: ["triceps", "delts", "chest"] },
    crunch: { primary: ["abs"] },
  })[key] as never;

describe("muscles", () => {
  it("counts primary as 1 and secondary as 0.5", () => {
    const c = setsPerMuscle(
      [s({}), s({}), s({ kind: "warmup" }), s({ exerciseKey: "unknown" })],
      muscles,
    );
    expect(c.chest).toBe(2);
    expect(c.triceps).toBe(1);
    expect(c.quads).toBe(0);
  });

  it("filters by window", () => {
    const sets = [s({ completedAt: 10 }), s({ completedAt: 20 }), s({ completedAt: null })];
    expect(setsInWindow(sets, 10, 20)).toHaveLength(1);
  });

  it("maps sets to heat levels", () => {
    const t = { min: 10, max: 20 };
    expect([0, 4, 6, 10, 20, 21].map((x) => heatLevel(x, t))).toEqual([0, 1, 2, 3, 3, 4]);
  });

  it("marks recovering muscles and mirrors obliques", () => {
    const now = 10 * 86_400_000;
    const sets = [
      ...Array.from({ length: 6 }, () => s({ completedAt: now - 3_600_000 })),
      s({ completedAt: now - RECOVERY_WINDOW_MS - 1 }),
      s({ completedAt: now - 8 * 86_400_000 }),
      s({ exerciseKey: "crunch", completedAt: now - 1 }),
    ];
    const state = muscleHeat(sets, muscles, now, {
      target: { min: 10, max: 20 },
      recoveryThreshold: 6,
    });
    const chest = state.find((m) => m.muscle === "chest");
    expect(chest).toMatchObject({ weekSets: 7, recentSets: 6, recovering: true, heat: 2 });
    expect(state.find((m) => m.muscle === "triceps")).toMatchObject({
      recentSets: 3,
      recovering: false,
    });
    expect(state.find((m) => m.muscle === "obliques")).toMatchObject({ weekSets: 1, heat: 1 });
  });
});

describe("consistency", () => {
  it("needs 75 % of planned days", () => {
    expect(isWeekDone(4, 3)).toBe(true);
    expect(isWeekDone(4, 2)).toBe(false);
    expect(isWeekDone(0, 3)).toBe(false);
  });

  it("computes streaks with neutral and current weeks", () => {
    const r = consistency(
      [
        { weekStart: "2026-11-30", planned: 3, done: 3 },
        { weekStart: "2026-11-16", planned: 3, done: 1 },
        { weekStart: "2026-11-23", planned: 3, done: 3 },
        { weekStart: "2026-12-07", planned: 0, done: 0 },
        { weekStart: "2026-12-14", planned: 3, done: 1 },
      ],
      "2026-12-14",
    );
    expect(r.weeks.map((w) => w.status)).toEqual([
      "missed",
      "done",
      "done",
      "neutral",
      "in_progress",
    ]);
    expect(r).toMatchObject({ streak: 2, bestStreak: 2, doneWeeks: 2, plannedWeeks: 3 });
    expect(
      consistency([{ weekStart: "2026-12-14", planned: 3, done: 3 }], "2026-12-14").streak,
    ).toBe(1);
  });

  it("buckets workout dates into weeks", () => {
    const weeks = bucketWeeks(
      ["2026-12-01", "2026-12-01", "2026-12-03", "2026-12-15"],
      "2026-12-02",
      "2026-12-16",
      3,
    );
    expect(weeks).toEqual([
      { weekStart: "2026-11-30", planned: 3, done: 2 },
      { weekStart: "2026-12-07", planned: 3, done: 0 },
      { weekStart: "2026-12-14", planned: 3, done: 1 },
    ]);
    const sunday = bucketWeeks(
      [],
      "2026-12-16",
      "2026-12-16",
      (ws) => (ws === "2026-12-13" ? 2 : 0),
      7,
    );
    expect(sunday).toEqual([{ weekStart: "2026-12-13", planned: 2, done: 0 }]);
  });
});

describe("schedule", () => {
  it("finds the block week, wrapping and pre-start", () => {
    const weeks = [{ week: 3, deload: true }];
    expect(blockWeek("2026-12-02", "2026-12-16", 3, weeks)).toMatchObject({
      week: 3,
      cycle: 1,
      spec: { deload: true },
    });
    expect(blockWeek("2026-12-02", "2026-12-21", 3, weeks)).toMatchObject({
      week: 1,
      cycle: 2,
      spec: { week: 1 },
    });
    expect(blockWeek("2026-12-20", "2026-12-01", 3, weeks).week).toBe(1);
    expect(blockWeek(null, "2026-12-01", 0, []).week).toBe(1);
  });

  const weekly = [
    { id: "mon", ord: 0, weekday: 1 },
    { id: "wed", ord: 1, weekday: 3 },
    { id: "fri", ord: 2, weekday: 5 },
  ];

  it("picks today's weekday day", () => {
    const t = resolveToday(weekly, [], "2026-12-16");
    expect(t).toMatchObject({ mode: "weekday", status: "train", dayId: "wed", missed: ["mon"] });
    expect(t.next).toEqual({ dayId: "fri", date: "2026-12-18" });
    expect(t.strip.map((d) => d.state)).toEqual([
      "missed",
      "rest",
      "today",
      "rest",
      "planned",
      "rest",
      "rest",
    ]);
  });

  it("reports done and rest days", () => {
    const h: ScheduleHistory[] = [
      { dayId: "mon", localDate: "2026-12-15", status: "done" },
      { dayId: "wed", localDate: "2026-12-16", status: "done" },
    ];
    const done = resolveToday(weekly, h, "2026-12-16");
    expect(done).toMatchObject({ status: "done", dayId: null, missed: [] });
    expect(done.strip.map((d) => d.state).slice(0, 3)).toEqual(["rest", "done", "done"]);
    const rest = resolveToday(
      weekly,
      [{ dayId: "wed", localDate: "2026-12-16", status: "skipped" }],
      "2026-12-17",
    );
    expect(rest).toMatchObject({ status: "rest", dayId: null, missed: ["mon"] });
    expect(rest.strip[2]?.state).toBe("skipped");
    expect(resolveToday([{ id: "sun", ord: 0, weekday: 7 }], [], "2026-12-14").next).toEqual({
      dayId: "sun",
      date: "2026-12-20",
    });
  });

  it("rotates days without weekdays", () => {
    const days = [
      { id: "a", ord: 0, weekday: null },
      { id: "b", ord: 1, weekday: 2 },
    ];
    expect(resolveToday(days, [], "2026-12-16")).toMatchObject({
      mode: "rotation",
      status: "train",
      dayId: "a",
    });
    const h: ScheduleHistory[] = [
      { dayId: "a", localDate: "2026-12-14", status: "done" },
      { dayId: "b", localDate: "2026-12-15", status: "skipped" },
      { dayId: "a", localDate: "2026-12-13", status: "abandoned" },
      { dayId: "zzz", localDate: "2026-12-15", status: "done" },
    ];
    expect(resolveToday(days, h, "2026-12-16")).toMatchObject({ dayId: "a", next: { dayId: "a" } });
    const today = resolveToday(
      days,
      [...h, { dayId: "a", localDate: "2026-12-16", status: "done" }],
      "2026-12-16",
    );
    expect(today).toMatchObject({ status: "done", dayId: null, next: { dayId: "b", date: null } });
    expect(today.strip.map((d) => d.state).slice(0, 4)).toEqual(["done", "done", "done", "rest"]);
    expect(resolveToday([], [], "2026-12-16")).toMatchObject({ status: "rest", next: null });
  });
});
