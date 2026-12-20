import { Registry } from "@study/commands";
import { createRepository, openStore, pendingCount, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  createPlan,
  type ExerciseView,
  type PlanDetail,
  type PlanItemView,
  type PlanView,
  type SetLogResult,
  type SportCtx,
  type SportSettings,
  type SportSetupResult,
  type SuggestOutput,
  sportCommands,
  sportKeys,
  type TodayResult,
  uuidv5,
  type WorkoutDetail,
  type WorkoutView,
} from "./index";

const BENCH = "fedb:Barbell_Bench_Press_-_Medium_Grip";
const SQUAT = "fedb:Barbell_Squat";
const RAISE = "fedb:Side_Lateral_Raise";
const PULLUP = "fedb:Pullups";

async function harness(nowIso = "2026-12-16T08:00:00Z") {
  let now = Date.parse(nowIso);
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: SportCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(sportCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const setup = await run<SportSetupResult & SportSettings>("sport.setup");
  return {
    store,
    ctx,
    registry,
    run,
    setup,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

type H = Awaited<ReturnType<typeof harness>>;

/** План «Верх/Низ»: пн — верх (жим, махи), ср — низ (присід), пт — підтягування. */
async function upperLower(h: H, extra: Partial<Parameters<typeof createPlan>[1]> = {}) {
  const plan = await createPlan(h.ctx, {
    name: "Upper/Lower",
    nameUk: "Верх/Низ",
    lengthWeeks: 3,
    weeks: [{ week: 1 }, { week: 2 }, { week: 3, deload: true, setsFactor: 0.5, loadFactor: 0.9 }],
    progression: { type: "double", incrementG: 2_500 },
    days: [
      {
        key: "upper",
        name: "Upper",
        nameUk: "Верх",
        weekday: 1,
        items: [
          {
            exerciseKey: BENCH,
            sets: 3,
            repsMin: 6,
            repsMax: 8,
            rirMin: 2,
            restS: 150,
            warmupSets: 2,
            load: { kind: "weight", loadG: 60_000 },
          },
          { exerciseKey: RAISE, sets: 3, repsMin: 12, repsMax: 15, groupLabel: "A" },
        ],
      },
      {
        key: "lower",
        name: "Lower",
        weekday: 3,
        items: [
          {
            exerciseKey: SQUAT,
            sets: 3,
            repsMin: 5,
            repsMax: 5,
            progression: { type: "linear", incrementG: 2_500, failAfter: 2 },
            load: { kind: "weight", loadG: 100_000 },
          },
        ],
      },
      {
        key: "pull",
        name: "Pull",
        weekday: 5,
        items: [
          { exerciseKey: PULLUP, sets: 3, repsMin: 5, repsMax: 10, load: { kind: "bodyweight" } },
        ],
      },
    ],
    ...extra,
  });
  return plan;
}

describe("sport.setup and settings", () => {
  it("writes default settings once with deterministic ids", async () => {
    const h = await harness();
    expect(h.setup.created).toContain("units");
    expect(h.setup.created).toHaveLength(13);
    expect(h.setup).toMatchObject({
      units: "kg",
      barG: 20_000,
      e1rmFormula: "epley",
      weekStart: 1,
    });
    const again = await h.run<SportSetupResult>("sport.setup", { units: "lb" });
    expect(again.created).toEqual([]);
    const rows = await createRepository(h.store, schema.spSetting).list();
    expect(rows).toHaveLength(13);
    const units = rows.find((r) => r.key === "units");
    expect(units?.id).toBe(await uuidv5(sportKeys.setting("units")));
    expect(await pendingCount(h.store)).toBeGreaterThanOrEqual(13);
  });

  it("uses pound defaults before setup and validates values", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const ctx: SportCtx = { store, now: () => new Date(), timeZone: "UTC" };
    const registry = new Registry(sportCommands);
    const setup = await registry.invoke("sport.setup", { units: "lb" }, ctx, { caller: "user" });
    expect(setup.status === "done" && setup.output).toMatchObject({
      units: "lb",
      barG: 20_412,
      incrementG: 2_268,
    });

    const h = await harness();
    const s = await h.run<SportSettings>("sport.settings.set", {
      key: "targetSets",
      value: { min: 8, max: 16 },
    });
    expect(s.targetSets).toEqual({ min: 8, max: 16 });
    await expect(
      h.run("sport.settings.set", { key: "targetSets", value: { min: 20, max: 10 } }),
    ).rejects.toThrow(/min must not exceed max/);
    await expect(h.run("sport.settings.set", { key: "weekStart", value: 3 })).rejects.toThrow();
    const got = await h.run<SportSettings & { set: string[] }>("sport.settings.get");
    expect(got.set).toContain("targetSets");
  });

  it("switches unit-dependent defaults with units but keeps custom values", async () => {
    const h = await harness();
    await h.run("sport.settings.set", { key: "barG", value: 15_000 });
    const lb = await h.run<SportSettings>("sport.settings.set", { key: "units", value: "lb" });
    expect(lb).toMatchObject({ units: "lb", barG: 15_000, incrementG: 2_268 });
    expect(lb.plates[0]?.weightG).toBe(20_412);
    const same = await h.run<SportSettings>("sport.settings.set", { key: "units", value: "lb" });
    expect(same.barG).toBe(15_000);
  });

  it("ignores broken JSON from another device", async () => {
    const h = await harness();
    const repo = createRepository(h.store, schema.spSetting);
    const row = (await repo.list()).find((r) => r.key === "barG");
    await repo.update(row?.id as string, { valueJson: "{not json" });
    await repo.insert({ key: "unknown", valueJson: "1" });
    const s = await h.run<SportSettings & { set: string[] }>("sport.settings.get");
    expect(s.barG).toBe(20_000);
    expect(s.set).not.toContain("barG");
  });
});

describe("sport.exercise.*", () => {
  it("searches the library in both languages with filters", async () => {
    const h = await harness();
    const r = await h.run<{ total: number; items: ExerciseView[] }>("sport.exercise.search", {
      q: "жим лежачи",
      limit: 3,
    });
    expect(r.items[0]?.key).toBe(BENCH);
    const chest = await h.run<{ items: ExerciseView[] }>("sport.exercise.search", {
      muscle: "chest",
      equipment: "barbell",
      limit: 500,
    });
    expect(chest.items.every((e) => e.primary.includes("chest") && e.equipment === "barbell")).toBe(
      true,
    );
  });

  it("adds, updates, aliases and archives custom exercises", async () => {
    const h = await harness();
    const ex = await h.run<ExerciseView>("sport.exercise.add", {
      name: "Landmine Press",
      nameUk: "Жим мінної штанги",
      primary: ["delts"],
      secondary: ["triceps", "delts"],
      equipment: "barbell",
      aliases: ["landmine", "Landmine"],
    });
    expect(ex.key).toMatch(/^custom:/);
    expect(ex.secondary).toEqual(["triceps"]);
    expect(ex.aliases).toEqual(["landmine"]);
    await expect(
      h.run("sport.exercise.add", { name: "landmine press", primary: ["delts"] }),
    ).rejects.toThrow(/already exists/);
    const up = await h.run<ExerciseView>("sport.exercise.update", {
      key: ex.key,
      name: "Landmine Press (1 arm)",
      mechanic: "compound",
      incrementG: 1_250,
      mode: "reps",
      primary: ["delts", "chest"],
      secondary: [],
      equipment: "other",
      nameUk: null,
      notes: "half kneeling",
      aliases: ["mine press"],
    });
    expect(up).toMatchObject({
      mechanic: "compound",
      incrementG: 1_250,
      notes: "half kneeling",
      nameUk: null,
    });
    const al = await h.run<ExerciseView>("sport.exercise.alias.add", { key: ex.key, alias: "LMP" });
    expect(al.aliases).toEqual(["mine press", "LMP"]);
    const same = await h.run<ExerciseView>("sport.exercise.alias.add", {
      key: ex.key,
      alias: "lmp",
    });
    expect(same.aliases).toHaveLength(2);
    const found = await h.run<{ items: ExerciseView[] }>("sport.exercise.search", { q: "lmp" });
    expect(found.items[0]?.key).toBe(ex.key);

    await h.run("sport.exercise.archive", { key: ex.key });
    const hidden = await h.run<{ items: ExerciseView[] }>("sport.exercise.search", { q: "lmp" });
    expect(hidden.items).toHaveLength(0);
    const shown = await h.run<{ items: ExerciseView[] }>("sport.exercise.search", {
      q: "lmp",
      includeArchived: true,
      source: "custom",
    });
    expect(shown.items).toHaveLength(1);
    const back = await h.run<ExerciseView>("sport.exercise.archive", {
      key: ex.key,
      archived: false,
    });
    expect(back.archived).toBe(false);
    const got = await h.run<ExerciseView & { instructions: string[] }>("sport.exercise.get", {
      key: ex.key,
    });
    expect(got.instructions).toEqual([]);
  });

  it("stores library changes as one overlay with a deterministic id", async () => {
    const h = await harness();
    const a = await h.run<ExerciseView>("sport.exercise.alias.add", {
      key: BENCH,
      alias: "жимчик",
    });
    expect(a.aliases).toContain("жимчик");
    expect(a.rowId).toBe(await uuidv5(sportKeys.overlay(BENCH)));
    const u = await h.run<ExerciseView>("sport.exercise.update", {
      key: BENCH,
      incrementG: 1_000,
      notes: "pause",
    });
    expect(u).toMatchObject({
      incrementG: 1_000,
      notes: "pause",
      rowId: a.rowId,
      source: "library",
    });
    await expect(
      h.run("sport.exercise.update", { key: BENCH, primary: ["quads"] }),
    ).rejects.toThrow(/read-only/);
    await h.run("sport.exercise.archive", { key: RAISE });
    const rows = await createRepository(h.store, schema.spExercise).list();
    expect(rows).toHaveLength(2);
    const got = await h.run<ExerciseView & { instructions: string[] }>("sport.exercise.get", {
      key: BENCH,
    });
    expect(got.instructions.length).toBeGreaterThan(0);
    expect(got.nameUk).toBe("Жим штанги лежачи");
    await expect(h.run("sport.exercise.get", { key: "fedb:Nope" })).rejects.toThrow(/not found/);
    await expect(h.run("sport.exercise.get", { key: "custom:nope" })).rejects.toThrow(/not found/);
    const noop = await h.run<ExerciseView>("sport.exercise.update", { key: BENCH });
    expect(noop.incrementG).toBe(1_000);
  });
});

describe("sport.plan.*", () => {
  it("creates, lists, activates and archives plans", async () => {
    const h = await harness();
    const a = await upperLower(h);
    expect(a.status).toBe("draft");
    expect(a.days.map((d) => d.key)).toEqual(["upper", "lower", "pull"]);
    expect(a.days[0]?.items[0]).toMatchObject({
      exerciseKey: BENCH,
      exerciseNameUk: "Жим штанги лежачи",
      ord: 0,
    });
    expect(a.progression).toEqual({ type: "double", incrementG: 2_500 });
    expect(await h.run("sport.plan.active")).toBeNull();

    const act = await h.run<PlanView>("sport.plan.activate", { id: a.id });
    expect(act).toMatchObject({ status: "active", startDate: "2026-12-16" });
    const b = await upperLower(h, { name: "Second", progression: null });
    expect(b.progression).toBeNull();
    await h.run("sport.plan.activate", { id: b.id, startDate: "2026-12-14" });
    const active = await h.run<PlanDetail>("sport.plan.active");
    expect(active.id).toBe(b.id);
    expect((await h.run<PlanDetail>("sport.plan.get", { id: a.id })).status).toBe("draft");
    expect(await h.run<PlanView[]>("sport.plan.list", { status: "active" })).toHaveLength(1);
    expect(await h.run<PlanView[]>("sport.plan.list")).toHaveLength(2);
    const again = await h.run<PlanView>("sport.plan.activate", { id: b.id });
    expect(again.startDate).toBe("2026-12-14");

    const arch = await h.run<PlanView>("sport.plan.archive", { id: a.id });
    expect(arch.status).toBe("archived");
    expect((await h.run<PlanView>("sport.plan.archive", { id: a.id })).status).toBe("archived");
    expect(
      (await h.run<PlanView>("sport.plan.archive", { id: a.id, archived: false })).status,
    ).toBe("draft");
    expect(
      (await h.run<PlanView>("sport.plan.archive", { id: b.id, archived: false })).status,
    ).toBe("active");
    await expect(h.run("sport.plan.get", { id: "nope" })).rejects.toThrow(/not found/);
  });

  it("validates plans on create and update", async () => {
    const h = await harness();
    await expect(
      createPlan(h.ctx, {
        name: "X",
        days: [{ key: "a", name: "A", items: [{ exerciseKey: "fedb:Nope", sets: 3 }] }],
      }),
    ).rejects.toThrow(/not found/);
    await expect(
      createPlan(h.ctx, {
        name: "X",
        days: [
          { key: "a", name: "A", items: [{ exerciseKey: BENCH, sets: 3, repsMin: 8, repsMax: 6 }] },
        ],
      }),
    ).rejects.toThrow(/reps: min > max/);
    const p = await upperLower(h);
    const up = await h.run<PlanView>("sport.plan.update", {
      id: p.id,
      name: "UL",
      notes: "shoulder",
      lengthWeeks: 4,
      weeks: [{ week: 4, deload: true }],
      progression: { type: "rir" },
    });
    expect(up).toMatchObject({
      name: "UL",
      notes: "shoulder",
      lengthWeeks: 4,
      progression: { type: "rir" },
    });
    expect(
      (await h.run<PlanView>("sport.plan.update", { id: p.id, progression: null })).progression,
    ).toBeNull();
    expect((await h.run<PlanView>("sport.plan.update", { id: p.id })).name).toBe("UL");
    await expect(h.run("sport.plan.update", { id: p.id, lengthWeeks: 2 })).rejects.toThrow(
      /exceeds/,
    );
  });

  it("edits days and items with renumbering", async () => {
    const h = await harness();
    const p = await upperLower(h);
    const [upper, lower] = p.days as [PlanDetail["days"][0], PlanDetail["days"][0]];
    const day = await h.run<PlanDetail["days"][0]>("sport.plan.day.update", {
      id: lower.id,
      name: "Legs",
      weekday: null,
      ord: 0,
    });
    expect(day).toMatchObject({ name: "Legs", weekday: null, ord: 0 });
    const after = await h.run<PlanDetail>("sport.plan.get", { id: p.id });
    expect(after.days.map((d) => d.key)).toEqual(["lower", "upper", "pull"]);

    const added = await h.run<PlanItemView>("sport.plan.item.add", {
      dayId: upper.id,
      exerciseKey: PULLUP,
      sets: 2,
      repsMin: 5,
      position: 0,
    });
    expect(added.ord).toBe(0);
    let items = (await h.run<PlanDetail>("sport.plan.get", { id: p.id })).days[1]?.items ?? [];
    expect(items.map((i) => i.exerciseKey)).toEqual([PULLUP, BENCH, RAISE]);
    await expect(
      h.run("sport.plan.item.add", {
        dayId: upper.id,
        exerciseKey: BENCH,
        sets: 2,
        rirMin: 3,
        rirMax: 1,
      }),
    ).rejects.toThrow(/rir/);

    const up = await h.run<PlanItemView>("sport.plan.item.update", {
      id: added.id,
      sets: 4,
      load: { kind: "weight", loadG: 5_000 },
      progression: { type: "linear", every: "week" },
      exerciseKey: SQUAT,
    });
    expect(up).toMatchObject({
      sets: 4,
      load: { kind: "weight", loadG: 5_000 },
      exerciseKey: SQUAT,
    });
    const cleared = await h.run<PlanItemView>("sport.plan.item.update", {
      id: added.id,
      load: null,
      progression: null,
    });
    expect(cleared).toMatchObject({ load: null, progression: null });
    expect((await h.run<PlanItemView>("sport.plan.item.update", { id: added.id })).sets).toBe(4);
    await expect(h.run("sport.plan.item.update", { id: added.id, repsMax: 1 })).rejects.toThrow(
      /min > max/,
    );

    const moved = await h.run<PlanItemView[]>("sport.plan.item.move", {
      id: added.id,
      position: 5,
    });
    expect(moved.map((i) => i.exerciseKey)).toEqual([BENCH, RAISE, SQUAT]);
    const across = await h.run<PlanItemView[]>("sport.plan.item.move", {
      id: added.id,
      position: 0,
      toDayId: lower.id,
    });
    expect(across.map((i) => [i.exerciseKey, i.ord])).toEqual([
      [SQUAT, 0],
      [SQUAT, 1],
    ]);
    items =
      (await h.run<PlanDetail>("sport.plan.get", { id: p.id })).days.find((d) => d.id === upper.id)
        ?.items ?? [];
    expect(items.map((i) => i.ord)).toEqual([0, 1]);
    const other = await upperLower(h);
    await expect(
      h.run("sport.plan.item.move", { id: added.id, position: 0, toDayId: other.days[0]?.id }),
    ).rejects.toThrow(/within one plan/);

    await h.run("sport.plan.item.delete", { id: items[0]?.id });
    const left = (await h.run<PlanDetail>("sport.plan.get", { id: p.id })).days.find(
      (d) => d.id === upper.id,
    );
    expect(left?.items.map((i) => [i.exerciseKey, i.ord])).toEqual([[RAISE, 0]]);
    await expect(h.run("sport.plan.item.delete", { id: "nope" })).rejects.toThrow(/not found/);
    await expect(h.run("sport.plan.day.update", { id: "nope" })).rejects.toThrow(/not found/);
  });

  it("creates an empty plan and adds and removes days", async () => {
    const h = await harness();
    const empty = await h.run<PlanDetail>("sport.plan.create", { name: "My plan" });
    expect(empty).toMatchObject({ name: "My plan", status: "draft", source: "manual" });
    expect(empty.daysPerWeek).toBe(1);
    expect(empty.days.map((d) => [d.key, d.name, d.nameUk, d.items.length])).toEqual([
      ["day-1", "Day 1", "День 1", 0],
    ]);
    const two = await h.run<PlanDetail>("sport.plan.create", {
      name: "Split",
      days: [{ name: "Push", weekday: 1 }, { name: "Pull" }],
    });
    expect(two.days.map((d) => [d.key, d.weekday])).toEqual([
      ["day-1", 1],
      ["day-2", null],
    ]);
    await expect(h.run("sport.plan.create", { name: "x", days: [] })).rejects.toThrow();

    const legs = await h.run<PlanDetail["days"][0]>("sport.plan.day.add", {
      planId: empty.id,
      name: "Legs",
      nameUk: "Ноги",
      weekday: 3,
    });
    expect(legs).toMatchObject({ key: "day-2", name: "Legs", ord: 1, items: [] });
    const first = await h.run<PlanDetail["days"][0]>("sport.plan.day.add", {
      planId: empty.id,
      name: "Warm-up",
      position: 0,
    });
    expect(first.ord).toBe(0);
    let plan = await h.run<PlanDetail>("sport.plan.get", { id: empty.id });
    expect(plan.days.map((d) => [d.name, d.ord])).toEqual([
      ["Warm-up", 0],
      ["Day 1", 1],
      ["Legs", 2],
    ]);
    expect(plan.daysPerWeek).toBe(3);
    await h.run("sport.plan.item.add", { dayId: legs.id, exerciseKey: SQUAT, sets: 3 });

    expect(await h.run("sport.plan.day.delete", { id: legs.id })).toEqual({ deleted: legs.id });
    plan = await h.run<PlanDetail>("sport.plan.get", { id: empty.id });
    expect(plan.days.map((d) => [d.name, d.ord])).toEqual([
      ["Warm-up", 0],
      ["Day 1", 1],
    ]);
    expect(plan.daysPerWeek).toBe(2);
    // Ключ звільненого дня не повторює наявний.
    const again = await h.run<PlanDetail["days"][0]>("sport.plan.day.add", {
      planId: empty.id,
      name: "Again",
    });
    expect(plan.days.map((d) => d.key)).not.toContain(again.key);

    for (const d of (await h.run<PlanDetail>("sport.plan.get", { id: empty.id })).days.slice(1)) {
      await h.run("sport.plan.day.delete", { id: d.id });
    }
    const last = (await h.run<PlanDetail>("sport.plan.get", { id: empty.id })).days[0];
    await expect(h.run("sport.plan.day.delete", { id: last?.id })).rejects.toThrow(
      /at least one day/,
    );
    for (let i = 0; i < 6; i++) {
      await h.run("sport.plan.day.add", { planId: empty.id, name: `D${i}` });
    }
    await expect(h.run("sport.plan.day.add", { planId: empty.id, name: "8th" })).rejects.toThrow(
      /at most 7/,
    );

    // День активного тренування не видаляється.
    const ul = await upperLower(h);
    await h.run("sport.plan.activate", { id: ul.id });
    const today = await h.run<TodayResult>("sport.workout.today");
    const w = await h.run<{ workout: WorkoutView }>("sport.workout.start", {
      dayId: ul.days[0]?.id,
    });
    expect(today.plan?.id).toBe(ul.id);
    expect(w.workout.status).toBe("active");
    await expect(h.run("sport.plan.day.delete", { id: ul.days[0]?.id })).rejects.toThrow(
      /Finish the workout/,
    );
  });

  it("limits a day to 15 exercises", async () => {
    const h = await harness();
    const p = await createPlan(h.ctx, {
      name: "Big",
      days: [
        {
          key: "a",
          name: "A",
          items: Array.from({ length: 15 }, () => ({ exerciseKey: RAISE, sets: 1 })),
        },
        { key: "b", name: "B", items: [{ exerciseKey: BENCH, sets: 1 }] },
      ],
    });
    const [a, b] = p.days as [PlanDetail["days"][0], PlanDetail["days"][0]];
    await expect(
      h.run("sport.plan.item.add", { dayId: a.id, exerciseKey: BENCH, sets: 1 }),
    ).rejects.toThrow(/15/);
    await expect(
      h.run("sport.plan.item.move", { id: b.items[0]?.id, position: 0, toDayId: a.id }),
    ).rejects.toThrow(/15/);
  });
});

describe("sport.workout.* and sport.set.*", () => {
  it("returns no_plan without an active plan and runs a free workout", async () => {
    const h = await harness();
    const t = await h.run<TodayResult>("sport.workout.today");
    expect(t).toMatchObject({ status: "no_plan", plan: null, day: null, active: null, last: null });
    const { workout } = await h.run<{ workout: WorkoutView }>("sport.workout.start", {
      free: true,
    });
    expect(workout).toMatchObject({
      title: "Вільне тренування",
      planId: null,
      status: "active",
      source: "session",
    });
    const log = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: BENCH,
      weight: 60,
      reps: 10,
    });
    expect(log.set).toMatchObject({ loadG: 60_000, ord: 0, kind: "work" });
    expect(log.prs).toEqual([]);
    const s = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: BENCH,
      workoutId: workout.id,
    });
    expect(s).toMatchObject({ reason: "pick_load", rule: { type: "none" }, planItemId: null });
    const withActive = await h.run<SuggestOutput>("sport.set.suggest", { exerciseKey: BENCH });
    expect(withActive).toMatchObject({ reason: "repeat", loadG: 60_000, reps: null });
    await expect(h.run("sport.workout.skip")).rejects.toThrow(/No active plan/);
  });

  it("guides a plan session: today, suggestions, sets, PRs, finish", async () => {
    const h = await harness("2026-12-14T07:00:00Z"); // понеділок
    const plan = await upperLower(h);
    await h.run("sport.plan.activate", { id: plan.id });
    const today = await h.run<TodayResult>("sport.workout.today");
    expect(today).toMatchObject({
      status: "train",
      mode: "weekday",
      week: { week: 1, deload: false },
    });
    expect(today.day?.key).toBe("upper");
    const bench = today.day?.items[0];
    expect(bench?.suggestion).toMatchObject({
      loadG: 60_000,
      reason: "plan_load",
      sets: 3,
      reps: 6,
      rir: 2,
      restS: 150,
      units: "kg",
    });
    expect(bench?.suggestion.plates?.perSide).toEqual([20_000]);
    expect(bench?.suggestion.warmups.map((w) => w.loadG)).toEqual([22_500, 47_500]);
    expect(today.day?.items[1]?.suggestion).toMatchObject({
      restS: 90,
      reason: "pick_load",
      plates: null,
    });
    expect(today.next).toMatchObject({ name: "Lower", date: "2026-12-16" });

    const { workout } = await h.run<{ workout: WorkoutView; resumed: boolean }>(
      "sport.workout.start",
    );
    expect(workout).toMatchObject({
      dayId: plan.days[0]?.id,
      weekIndex: 1,
      title: "Верх",
      timeZone: "Europe/Kyiv",
    });
    const resumed = await h.run<{ resumed: boolean; workout: WorkoutView }>("sport.workout.start", {
      free: true,
    });
    expect(resumed).toMatchObject({ resumed: true, workout: { id: workout.id } });
    const during = await h.run<TodayResult>("sport.workout.today");
    expect(during.active?.id).toBe(workout.id);

    const item = bench as PlanItemView;
    await h.run("sport.set.log", {
      exerciseKey: BENCH,
      planItemId: item.id,
      kind: "warmup",
      loadG: 20_000,
      reps: 8,
    });
    for (const reps of [8, 8, 8]) {
      h.advance(180_000);
      await h.run("sport.set.log", {
        exerciseKey: BENCH,
        planItemId: item.id,
        loadG: 60_000,
        reps,
        rir: 2,
      });
    }
    h.advance(600_000);
    const done = await h.run<WorkoutDetail>("sport.workout.finish", { rpe: 7, note: "good" });
    expect(done.workout).toMatchObject({ status: "done", sessionRpe: 7, note: "good" });
    expect(done).toMatchObject({ setCount: 3, volume: 1_440_000, durationMs: 1_140_000, prs: [] });
    expect(done.exercises[0]).toMatchObject({ exerciseKey: BENCH, workSets: 3, bestE1rmG: 80_000 });
    await expect(h.run("sport.workout.finish")).rejects.toThrow(/No active workout/);
    await expect(h.run("sport.workout.finish", { id: workout.id })).rejects.toThrow(/not active/);

    // Наступного понеділка — +2,5 кг (double: усі по 8 з RIR ≥ 2), тиждень 2.
    h.setNow("2026-12-21T07:00:00Z");
    const next = await h.run<TodayResult>("sport.workout.today");
    expect(next.week).toMatchObject({ week: 2 });
    expect(next.last?.id).toBe(workout.id);
    expect(next.day?.items[0]?.suggestion).toMatchObject({
      loadG: 62_500,
      reason: "increase",
      lastLoadG: 60_000,
      last: { workoutId: workout.id },
    });
    expect(next.day?.items[0]?.suggestion.plates).toMatchObject({
      perSide: [20_000, 1_250],
      exact: true,
    });

    const w2 = (await h.run<{ workout: WorkoutView }>("sport.workout.start")).workout;
    expect(w2.weekIndex).toBe(2);
    h.advance(60_000);
    const pr = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: BENCH,
      planItemId: item.id,
      loadG: 62_500,
      reps: 8,
      rir: 2,
    });
    expect(pr.prs.map((p) => p.kind)).toEqual(["e1rm", "load"]);
    h.advance(60_000);
    const fix = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: BENCH,
      loadG: 62_500,
      reps: 6,
      rpe: 8,
    });
    expect(fix.set.rir).toBe(2);
    expect(fix.prs).toEqual([]);
    const upd = await h.run<SetLogResult>("sport.set.update", {
      id: fix.set.id,
      reps: 9,
      weight: 62.5,
      unit: "kg",
    });
    expect(upd.set).toMatchObject({ reps: 9, loadG: 62_500 });
    expect(upd.prs.map((p) => p.kind)).toEqual(["e1rm", "reps"]);
    const same = await h.run<SetLogResult>("sport.set.update", { id: fix.set.id });
    expect(same.set.reps).toBe(9);
    await expect(
      h.run("sport.set.update", { id: fix.set.id, loadG: 1, weight: 1 }),
    ).rejects.toThrow(/not both/);
    await expect(
      h.run("sport.set.log", { exerciseKey: BENCH, loadG: 1, reps: 1, rir: 1, rpe: 9 }),
    ).rejects.toThrow(/rir or rpe/);
    const detail = await h.run<WorkoutDetail>("sport.workout.get");
    expect(detail.prs.map((p) => p.kind).sort()).toEqual(["e1rm", "e1rm", "load", "reps"]);
    await h.run("sport.set.delete", { id: fix.set.id });
    await expect(h.run("sport.set.delete", { id: fix.set.id })).rejects.toThrow(/not found/);
    await expect(h.run("sport.set.update", { id: fix.set.id })).rejects.toThrow(/not found/);
    expect((await h.run<WorkoutDetail>("sport.workout.get", { id: w2.id })).setCount).toBe(1);

    const ab = await h.run<WorkoutView>("sport.workout.abandon");
    expect(ab.status).toBe("abandoned");
    await expect(h.run("sport.workout.abandon", { id: w2.id })).rejects.toThrow(/not active/);
    await expect(
      h.run("sport.set.log", { workoutId: w2.id, exerciseKey: BENCH, loadG: 1, reps: 1 }),
    ).rejects.toThrow(/abandoned/);
    const abDetail = await h.run<WorkoutDetail>("sport.workout.get", { id: w2.id });
    expect(abDetail.prs).toEqual([]);
    // Сети покинутого тренування не йдуть в історію: підказка знову 62,5 від першого тренування.
    const sug = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: BENCH,
      planItemId: item.id,
    });
    expect(sug).toMatchObject({ loadG: 62_500, lastLoadG: 60_000 });
  });

  it("applies deload weeks, linear failures and bodyweight", async () => {
    const h = await harness("2026-12-02T07:00:00Z"); // середа, тиждень 1
    const plan = await upperLower(h);
    await h.run("sport.plan.activate", { id: plan.id });
    const squat = plan.days[1]?.items[0] as PlanItemView;
    const session = async (date: string, reps: number[], loadG: number) => {
      h.setNow(`${date}T07:00:00Z`);
      await h.run("sport.workout.start", { dayId: plan.days[1]?.id });
      for (const r of reps) {
        h.advance(60_000);
        await h.run("sport.set.log", { exerciseKey: SQUAT, planItemId: squat.id, loadG, reps: r });
      }
      await h.run("sport.workout.finish");
    };
    await session("2026-12-02", [5, 4, 4], 100_000);
    h.setNow("2026-12-09T06:00:00Z");
    let s = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: SQUAT,
      planItemId: squat.id,
    });
    expect(s).toMatchObject({
      loadG: 100_000,
      reason: "hold",
      rule: { type: "linear" },
      week: { week: 2 },
    });
    await session("2026-12-09", [5, 5, 4], 100_000);
    h.setNow("2026-12-10T06:00:00Z");
    s = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: SQUAT,
      planItemId: squat.id,
    });
    expect(s).toMatchObject({ loadG: 90_000, reason: "fail_deload" });

    // Тиждень 3 — розвантаження: прогресія на паузі, 90 % ваги, половина підходів.
    h.setNow("2026-12-16T06:00:00Z");
    const t = await h.run<TodayResult>("sport.workout.today");
    expect(t.week).toMatchObject({ week: 3, deload: true });
    expect(t.day?.items[0]?.suggestion).toMatchObject({
      loadG: 90_000,
      sets: 2,
      reason: "deload_week",
    });
    await session("2026-12-16", [5, 5], 90_000);
    // Сесія в розвантаженні не зсуває прогресію: далі — знову від 100 кг (дві невдачі).
    h.setNow("2026-12-23T06:00:00Z");
    s = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: SQUAT,
      planItemId: squat.id,
    });
    expect(s).toMatchObject({ reason: "fail_deload", lastLoadG: 100_000, week: { week: 1 } });

    // Вага тіла підставляється з останнього зважування для `load: bodyweight`.
    const metrics = createRepository(h.store, schema.spBodyMetric);
    await metrics.insert({
      kind: "weight",
      valueInt: 79_000,
      localDate: "2026-12-01",
      measuredAt: 1,
    });
    await metrics.insert({
      kind: "weight",
      valueInt: 80_500,
      localDate: "2026-12-20",
      measuredAt: 2,
    });
    const pull = plan.days[2]?.items[0] as PlanItemView;
    await h.run("sport.workout.start", { dayId: plan.days[2]?.id });
    const bw = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: PULLUP,
      planItemId: pull.id,
      reps: 8,
    });
    expect(bw.set).toMatchObject({ bodyweightG: 80_500, loadG: null });
    const own = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: PULLUP,
      planItemId: pull.id,
      reps: 8,
      bodyweightG: 81_000,
    });
    expect(own.set.bodyweightG).toBe(81_000);
    const ps = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: PULLUP,
      planItemId: pull.id,
    });
    expect(ps).toMatchObject({
      bodyweight: true,
      reason: "hold",
      loadG: null,
      plates: null,
      warmups: [],
    });
  });

  it("lists, skips and reschedules workouts", async () => {
    const h = await harness("2026-12-14T07:00:00Z");
    const plan = await upperLower(h);
    await h.run("sport.plan.activate", { id: plan.id });
    const skipped = await h.run<WorkoutView>("sport.workout.skip", { note: "sick" });
    expect(skipped).toMatchObject({
      status: "skipped",
      dayId: plan.days[0]?.id,
      note: "sick",
      weekIndex: 1,
    });
    const t = await h.run<TodayResult>("sport.workout.today");
    expect(t.status).toBe("done");
    expect(t.strip[0]?.state).toBe("skipped");
    await expect(h.run("sport.workout.skip")).rejects.toThrow(/Nothing planned/);
    const forced = await h.run<TodayResult>("sport.workout.today", { dayId: plan.days[1]?.id });
    expect(forced).toMatchObject({ status: "train", day: { key: "lower" } });
    await expect(h.run("sport.workout.today", { dayId: "nope" })).rejects.toThrow(/not found/);

    h.setNow("2026-12-17T07:00:00Z"); // четвер, середу пропущено
    const thu = await h.run<TodayResult>("sport.workout.today");
    expect(thu).toMatchObject({
      status: "rest",
      missed: [{ name: "Lower" }],
      next: { name: "Pull" },
    });
    const past = await h.run<{ workout: WorkoutView }>("sport.workout.start", {
      dayId: plan.days[1]?.id,
      date: "2026-12-16",
    });
    expect(past.workout).toMatchObject({ source: "manual", localDate: "2026-12-16" });
    await h.run("sport.set.log", { exerciseKey: SQUAT, loadG: 100_000, reps: 5 });
    await h.run("sport.workout.finish");
    const moved = await h.run<WorkoutView>("sport.workout.reschedule", {
      id: past.workout.id,
      date: "2026-12-24",
    });
    expect(moved).toMatchObject({ localDate: "2026-12-24", weekIndex: 2 });
    const free = await h.run<{ workout: WorkoutView }>("sport.workout.start", {
      free: true,
      title: "Cardio",
    });
    await h.run("sport.workout.abandon");
    const freeMoved = await h.run<WorkoutView>("sport.workout.reschedule", {
      id: free.workout.id,
      date: "2026-12-01",
    });
    expect(freeMoved.weekIndex).toBeNull();
    const skippedOther = await h.run<WorkoutView>("sport.workout.skip", {
      dayId: plan.days[2]?.id,
      date: "2026-12-18",
    });
    expect(skippedOther.localDate).toBe("2026-12-18");

    type ListItem = WorkoutView & { setCount: number; volume: number; durationMs: number | null };
    const all = await h.run<{ total: number; items: ListItem[] }>("sport.workout.list");
    expect(all.total).toBe(4);
    expect(all.items.map((w) => w.localDate)).toEqual([
      "2026-12-24",
      "2026-12-18",
      "2026-12-14",
      "2026-12-01",
    ]);
    expect(all.items[0]).toMatchObject({ setCount: 1, volume: 500_000 });
    const dec = await h.run<{ items: ListItem[] }>("sport.workout.list", {
      from: "2026-12-10",
      to: "2026-12-20",
      status: "skipped",
      planId: plan.id,
      limit: 1,
    });
    expect(dec.items.map((w) => w.localDate)).toEqual(["2026-12-18"]);
    const empty = await h.run<{ items: ListItem[] }>("sport.workout.list", { from: "2030-01-01" });
    expect(empty.items).toEqual([]);
    await expect(h.run("sport.workout.get", { id: "nope" })).rejects.toThrow(/not found/);
    await expect(
      h.run("sport.workout.reschedule", { id: "nope", date: "2026-12-01" }),
    ).rejects.toThrow(/not found/);
  });

  it("rotates days without weekdays and uses pounds", async () => {
    const h = await harness("2026-12-16T07:00:00Z");
    await h.run("sport.settings.set", { key: "units", value: "lb" });
    const plan = await createPlan(h.ctx, {
      name: "AB",
      units: "lb",
      progression: { type: "linear", incrementG: 2_268 },
      days: [
        { key: "a", name: "A", items: [{ exerciseKey: BENCH, sets: 1, repsMin: 5, repsMax: 5 }] },
        { key: "b", name: "B", items: [{ exerciseKey: RAISE, sets: 1, repsMin: 10, repsMax: 12 }] },
      ],
    });
    await h.run("sport.plan.activate", { id: plan.id });
    expect((await h.run<TodayResult>("sport.workout.today")).day?.key).toBe("a");
    await h.run("sport.workout.start");
    const log = await h.run<SetLogResult>("sport.set.log", {
      exerciseKey: BENCH,
      weight: 225,
      reps: 5,
    });
    expect(log.set.loadG).toBe(102_058);
    await h.run("sport.workout.finish");
    const t = await h.run<TodayResult>("sport.workout.today");
    expect(t).toMatchObject({ status: "done", mode: "rotation", next: { name: "B" } });
    h.setNow("2026-12-17T07:00:00Z");
    expect((await h.run<TodayResult>("sport.workout.today")).day?.key).toBe("b");
    const s = await h.run<SuggestOutput>("sport.set.suggest", {
      exerciseKey: BENCH,
      planItemId: plan.days[0]?.items[0]?.id,
    });
    // 225 lb + 5 lb = 230 lb ровно дисками по 45/2,5 lb.
    expect(s).toMatchObject({ units: "lb", reason: "increase", loadG: 104_326 });
    expect(s.plates).toMatchObject({ exact: true, perSide: [20_412, 20_412, 1_134] });
    const raise = await h.run<SuggestOutput>("sport.set.suggest", { exerciseKey: RAISE });
    expect(raise).toMatchObject({ rule: { type: "none" }, loadG: null });
  });
});
