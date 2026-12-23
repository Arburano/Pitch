import { and, asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createRepository, openStore, pendingCount, SYNCED_TABLES, schema } from "./index";
import { MIGRATIONS } from "./migrate";
import { createNodeExecutor } from "./testing/nodeExecutor";

const SPORT_TABLES = [
  "sp_exercise",
  "sp_plan",
  "sp_plan_day",
  "sp_plan_item",
  "sp_workout",
  "sp_set",
  "sp_body_metric",
  "sp_photo",
  "sp_setting",
] as const;

async function sport() {
  return openStore(createNodeExecutor(), { deviceKind: "android" });
}

async function outboxTables(store: Awaited<ReturnType<typeof sport>>) {
  const rows = await store.db
    .select()
    .from(schema.syncOutbox)
    .orderBy(asc(schema.syncOutbox.seq))
    .all();
  return rows.map((r) => r.tableName);
}

describe("sport tables", () => {
  it("registers every sp_* table; only sp_body_metric is append-only", () => {
    const registered = Object.keys(SYNCED_TABLES).filter((n) => n.startsWith("sp_"));
    expect(registered.sort()).toEqual([...SPORT_TABLES].sort());
    for (const name of SPORT_TABLES) {
      expect(SYNCED_TABLES[name].mode).toBe(name === "sp_body_metric" ? "append" : "lww");
    }
  });

  it("creates all sp_* tables in a single new migration", () => {
    const creating = MIGRATIONS.filter((m) =>
      m.statements.some((s) => s.includes("CREATE TABLE `sp_")),
    );
    expect(creating).toHaveLength(1);
    const created = creating[0]?.statements
      .map((s) => /^CREATE TABLE `(sp_[a-z_]+)`/.exec(s)?.[1])
      .filter(Boolean);
    expect(created?.sort()).toEqual([...SPORT_TABLES].sort());
  });

  it("inserts exercises with defaults, updates and soft-deletes", async () => {
    const store = await sport();
    const exercises = createRepository(store, schema.spExercise);
    const e = await exercises.insert({
      key: "custom:0193b0c0-0000-7000-8000-000000000001",
      source: "custom",
      name: "Landmine press",
    });
    expect(e).toMatchObject({
      nameUk: null,
      primaryJson: "[]",
      secondaryJson: "[]",
      aliasesJson: "[]",
      mode: "reps",
      incrementG: null,
      archived: false,
    });

    const updated = await exercises.update(e.id, {
      aliasesJson: JSON.stringify(["mine press"]),
      incrementG: 1250,
    });
    expect(JSON.parse(updated?.aliasesJson ?? "")).toEqual(["mine press"]);
    expect(updated?.incrementG).toBe(1250);
    expect((updated?.rev ?? "") > e.rev).toBe(true);

    expect(await exercises.remove(e.id)).toBe(true);
    expect(await exercises.get(e.id)).toBeUndefined();
    const raw = await store.db.select().from(schema.spExercise).all();
    expect(raw).toHaveLength(1);
    expect(raw[0]?.isDeleted).toBe(true);
    expect(await outboxTables(store)).toEqual(["sp_exercise", "sp_exercise", "sp_exercise"]);
  });

  it("stores a plan tree with JSON columns and the untouched source text", async () => {
    const store = await sport();
    const plans = createRepository(store, schema.spPlan);
    const days = createRepository(store, schema.spPlanDay);
    const items = createRepository(store, schema.spPlanItem);

    const sourceText = '```json\n{"format":"lifeos.sport-plan","version":1}\n```';
    const plan = await plans.insert({ name: "Upper / Lower", source: "llm", sourceText });
    expect(plan).toMatchObject({
      status: "draft",
      units: "kg",
      lengthWeeks: 1,
      weeksJson: "[]",
      progressionJson: "{}",
      schemaVersion: 1,
    });
    const day = await days.insert({ planId: plan.id, key: "A", name: "Upper", weekday: 1 });
    expect(day.ord).toBe(0);
    const weeks = [{ index: 1 }, { index: 4, deload: true, setsFactor: 0.5 }];
    await plans.update(plan.id, {
      status: "active",
      lengthWeeks: 4,
      weeksJson: JSON.stringify(weeks),
    });
    const item = await items.insert({
      dayId: day.id,
      exerciseKey: "fedb:Barbell_Bench_Press_-_Medium_Grip",
      sets: 3,
      repsMin: 6,
      repsMax: 10,
      rirMin: 1,
      rirMax: 2,
      restS: 150,
      loadJson: JSON.stringify({ kind: "kg", value: 60 }),
    });
    expect(item).toMatchObject({ warmupSets: 0, progressionJson: null, groupLabel: null });

    const active = await plans.list(eq(schema.spPlan.status, "active"));
    expect(active.map((p) => p.id)).toEqual([plan.id]);
    expect(JSON.parse(active[0]?.weeksJson ?? "")).toEqual(weeks);
    expect(active[0]?.sourceText).toBe(sourceText);
    expect(await items.list(eq(schema.spPlanItem.dayId, day.id))).toHaveLength(1);
    expect(await days.list(eq(schema.spPlanDay.planId, plan.id))).toHaveLength(1);
    expect(await outboxTables(store)).toEqual([
      "sp_plan",
      "sp_plan_day",
      "sp_plan",
      "sp_plan_item",
    ]);
  });

  it("logs sets in integer grams, corrects a typo with a new rev and soft-deletes", async () => {
    const store = await sport();
    const workouts = createRepository(store, schema.spWorkout);
    const sets = createRepository(store, schema.spSet);

    const w = await workouts.insert({
      title: "Upper",
      localDate: "2026-12-16",
      timeZone: "Europe/Kyiv",
      startedAt: 1_797_400_000_000,
    });
    expect(w).toMatchObject({ status: "active", source: "session", planId: null });

    // 225 lb = 102 058 g — exact integer, no float kg.
    const s1 = await sets.insert({
      workoutId: w.id,
      exerciseKey: "fedb:Barbell_Squat",
      ord: 1,
      loadG: 102_058,
      reps: 5,
      rir: 2,
    });
    expect(s1.kind).toBe("work");
    expect(s1.loadG).toBe(102_058);
    const warm = await sets.insert({
      workoutId: w.id,
      exerciseKey: "fedb:Barbell_Squat",
      ord: 0,
      kind: "warmup",
      loadG: 60_000,
      reps: 8,
    });

    const fixed = await sets.update(s1.id, { loadG: 100_000 });
    expect(fixed?.id).toBe(s1.id);
    expect(fixed?.loadG).toBe(100_000);
    expect((fixed?.rev ?? "") > s1.rev).toBe(true);

    expect(await sets.remove(warm.id)).toBe(true);
    await workouts.update(w.id, { status: "done", endedAt: 1_797_403_600_000, sessionRpe: 8 });

    const work = await sets.list(
      and(eq(schema.spSet.workoutId, w.id), eq(schema.spSet.exerciseKey, "fedb:Barbell_Squat")),
    );
    expect(work.map((s) => s.loadG)).toEqual([100_000]);
    const today = await workouts.list(eq(schema.spWorkout.localDate, "2026-12-16"));
    expect(today[0]).toMatchObject({ status: "done", sessionRpe: 8 });
    expect(await pendingCount(store)).toBe(6);
  });

  it("body metrics are append-only", async () => {
    const store = await sport();
    const metrics = createRepository(store, schema.spBodyMetric);
    const m = await metrics.insert({
      kind: "weight",
      valueInt: 82_400,
      localDate: "2026-12-16",
      measuredAt: 1_797_400_000_000,
    });
    await metrics.insert({
      kind: "waist",
      valueInt: 845,
      localDate: "2026-12-16",
      measuredAt: 1_797_400_000_000,
    });
    await expect(metrics.update(m.id, { valueInt: 82_000 })).rejects.toThrow(/append-only/);
    await expect(metrics.remove(m.id)).rejects.toThrow(/append-only/);
    const weights = await metrics.list(eq(schema.spBodyMetric.kind, "weight"));
    expect(weights.map((r) => r.valueInt)).toEqual([82_400]);
    expect(await outboxTables(store)).toEqual(["sp_body_metric", "sp_body_metric"]);
  });

  it("stores photo metadata and settings with a caller-chosen id", async () => {
    const store = await sport();
    const photos = createRepository(store, schema.spPhoto);
    const settings = createRepository(store, schema.spSetting);

    const p = await photos.insert({
      localDate: "2026-12-16",
      pose: "front",
      fileRef: "sport/photos/2026-12-16-front.jpg",
      deviceIdOrigin: store.deviceId,
    });
    expect(p).toMatchObject({ width: null, height: null, deviceIdOrigin: store.deviceId });

    const id = "5b0c7f8e-1d2a-5c3b-9e4f-000000000001";
    const s = await settings.insert({ id, key: "units", valueJson: '"kg"' });
    expect(s.id).toBe(id);
    await settings.update(id, { valueJson: '"lb"' });
    expect((await settings.get(id))?.valueJson).toBe('"lb"');
    expect(await outboxTables(store)).toEqual(["sp_photo", "sp_setting", "sp_setting"]);
  });
});
