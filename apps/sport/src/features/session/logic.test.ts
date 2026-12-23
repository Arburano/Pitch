import type { SetView, SuggestOutput, TodayItem } from "@study/sport-module";
import { describe, expect, it } from "vitest";
import {
  adjustRest,
  blockOrder,
  blocksOf,
  buildRows,
  nextPending,
  parseRest,
  restAfter,
  restLeftS,
  startRest,
} from "./logic";

function suggestion(p: Partial<SuggestOutput> = {}): SuggestOutput {
  return {
    loadG: 80_000,
    sets: 3,
    reps: 8,
    repsMin: 6,
    repsMax: 8,
    rir: 2,
    reason: "hold",
    lastLoadG: 80_000,
    bodyweight: false,
    exerciseKey: "fedb:Bench",
    planItemId: "i1",
    units: "kg",
    restS: 150,
    rule: { type: "double" },
    incrementG: 2_500,
    week: null,
    plates: null,
    warmups: [],
    last: {
      workoutId: "w0",
      localDate: "2026-12-07",
      sets: [
        { loadG: 80_000, reps: 8, rir: 2 },
        { loadG: 80_000, reps: 8, rir: 2 },
        { loadG: 80_000, reps: 7, rir: 1 },
      ],
    },
    bestE1rmG: 100_000,
    ...p,
  };
}

function item(id: string, p: Partial<TodayItem> = {}): TodayItem {
  return {
    id,
    dayId: "d1",
    ord: 0,
    exerciseKey: `fedb:${id}`,
    exerciseName: null,
    exerciseNameUk: null,
    groupLabel: null,
    sets: 3,
    repsMin: 6,
    repsMax: 8,
    durationMinS: null,
    durationMaxS: null,
    rirMin: 2,
    rirMax: 2,
    restS: 150,
    warmupSets: 0,
    technique: null,
    load: null,
    progression: null,
    notes: null,
    suggestion: suggestion({ planItemId: id, exerciseKey: `fedb:${id}` }),
    ...p,
  };
}

let seq = 0;
function logged(itemId: string, kind: SetView["kind"], loadG: number, reps: number): SetView {
  seq++;
  return {
    id: `s${seq}`,
    workoutId: "w1",
    exerciseKey: `fedb:${itemId}`,
    planItemId: itemId,
    ord: seq,
    kind,
    groupLabel: null,
    loadG,
    reps,
    durationS: null,
    distanceM: null,
    rir: 2,
    bodyweightG: null,
    completedAt: seq,
    createdAt: 0,
    updatedAt: 0,
    rev: String(seq),
  } as SetView;
}

describe("buildRows", () => {
  it("prefills work sets from the suggestion and shows last time per set", () => {
    const rows = buildRows(item("i1"), []);
    expect(rows.map((r) => r.kind)).toEqual(["work", "work", "work"]);
    expect(rows[0]).toMatchObject({ loadG: 80_000, reps: 8, rir: 2, logged: null });
    expect(rows[2]?.prev).toEqual({ loadG: 80_000, reps: 7 });
  });

  it("puts warm-ups first and matches logged sets to rows of their kind", () => {
    const it1 = item("i1", {
      suggestion: suggestion({ warmups: [{ loadG: 40_000, reps: 8, percent: 50 }] }),
    });
    const rows = buildRows(it1, [
      logged("i1", "warmup", 40_000, 8),
      logged("i1", "work", 82_500, 7),
    ]);
    expect(rows.map((r) => `${r.kind}${r.n}`)).toEqual(["warmup1", "work1", "work2", "work3"]);
    expect(rows[0]?.logged).not.toBeNull();
    expect(rows[1]?.logged?.loadG).toBe(82_500);
    // Наступний підхід бере вагу й повтори щойно записаного.
    expect(rows[2]).toMatchObject({ loadG: 82_500, reps: 7, logged: null });
  });

  it("adds drop sets for the dropset technique and user extras", () => {
    const rows = buildRows(item("i1", { technique: "dropset" }), [], { work: 1, drop: 0 });
    expect(rows.filter((r) => r.kind === "work")).toHaveLength(4);
    const drops = rows.filter((r) => r.kind === "drop");
    expect(drops.map((d) => d.loadG)).toEqual([55_000, 35_000]);
    expect(drops.every((d) => d.reps === null && d.rir === 0)).toBe(true);
  });

  it("keeps extra logged sets beyond the plan as their own rows", () => {
    const sets = [1, 2, 3, 4].map(() => logged("i1", "work", 80_000, 8));
    expect(buildRows(item("i1"), sets).filter((r) => r.logged)).toHaveLength(4);
  });
});

describe("supersets", () => {
  const a1 = item("a1", { groupLabel: "A" });
  const a2 = item("a2", { groupLabel: "A" });
  const solo = item("b");

  it("groups adjacent items with the same label", () => {
    expect(blocksOf([a1, a2, solo]).map((b) => b.items.length)).toEqual([2, 1]);
  });

  it("alternates A1/A2 per round and rests only after the round", () => {
    const order = blockOrder([buildRows(a1, []), buildRows(a2, [])]);
    expect(order.map((r) => `${r.itemId}:${r.n}`).slice(0, 4)).toEqual([
      "a1:1",
      "a2:1",
      "a1:2",
      "a2:2",
    ]);
    const first = nextPending(order);
    expect(first?.itemId).toBe("a1");
    expect(restAfter(order, order[0] as never)).toBe(false);
    expect(restAfter(order, order[1] as never)).toBe(true);
  });

  it("does not rest after warm-ups or between drop sets", () => {
    const rows = buildRows(
      item("d", {
        technique: "dropset",
        suggestion: suggestion({ sets: 1, warmups: [{ loadG: 40_000, reps: 8, percent: 50 }] }),
      }),
      [],
    );
    const order = blockOrder([rows]);
    expect(order.map((r) => r.kind)).toEqual(["warmup", "work", "drop", "drop"]);
    expect(restAfter(order, order[0] as never)).toBe(false);
    expect(restAfter(order, order[1] as never)).toBe(false);
    expect(restAfter(order, order[3] as never)).toBe(true);
  });
});

describe("rest timer", () => {
  it("stores the end time and counts down from the clock", () => {
    const t = startRest("w1", 150, 1_000_000);
    expect(t.endAt).toBe(1_150_000);
    expect(restLeftS(t, 1_000_000)).toBe(150);
    expect(restLeftS(t, 1_149_100)).toBe(1);
    expect(restLeftS(t, 2_000_000)).toBe(0);
  });

  it("moves the end by ±15 s, never into the past", () => {
    const t = startRest("w1", 60, 0);
    expect(restLeftS(adjustRest(t, 15, 0), 0)).toBe(75);
    expect(adjustRest(t, 15, 0).totalS).toBe(75);
    expect(restLeftS(adjustRest(t, -15, 50_000), 50_000)).toBe(0);
  });

  it("parses only well-formed saved timers", () => {
    expect(parseRest(JSON.stringify(startRest("w", 10, 0)))).toMatchObject({ workoutId: "w" });
    expect(parseRest("{broken")).toBeNull();
    expect(parseRest(JSON.stringify({ endAt: 1 }))).toBeNull();
    expect(parseRest(null)).toBeNull();
  });
});
