import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type AnalyticsConsistency,
  type AnalyticsExercise,
  type AnalyticsExerciseRow,
  type AnalyticsMuscles,
  type AnalyticsOverview,
  createPlan,
  e1rm,
  type PrRow,
  repos,
  type SetKind,
  type SportCtx,
  sportCommands,
} from "./index";

const BENCH = "fedb:Barbell_Bench_Press_-_Medium_Grip";
const SQUAT = "fedb:Barbell_Squat";
const DEADLIFT = "fedb:Barbell_Deadlift";
const RAISE = "fedb:Side_Lateral_Raise";
const CALF = "fedb:Standing_Calf_Raises";

interface SeedSet {
  key: string;
  loadG: number;
  reps: number;
  sets?: number;
  rir?: number;
  kind?: SetKind;
}
interface SeedWorkout {
  date: string;
  title: string;
  status?: "done" | "abandoned" | "skipped";
  sets: SeedSet[];
}

async function harness() {
  let now = Date.parse("2026-12-16T08:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: SportCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(sportCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  await run("sport.setup");
  const today = now;
  /** Тренування з підходами через репозиторії (час — 15:00 UTC дати, підходи щохвилини). */
  const seed = async (list: SeedWorkout[]) => {
    const r = repos(ctx);
    for (const w of list) {
      const start = Date.parse(`${w.date}T15:00:00Z`);
      now = start;
      const status = w.status ?? "done";
      const row = await r.workouts.insert({
        planId: null,
        dayId: null,
        weekIndex: null,
        title: w.title,
        localDate: w.date,
        timeZone: "Europe/Kyiv",
        startedAt: status === "skipped" ? null : start,
        endedAt: status === "done" ? start + 3_600_000 : null,
        status,
        sessionRpe: null,
        note: null,
        source: "session",
      });
      let ord = 0;
      for (const s of w.sets) {
        for (let i = 0; i < (s.sets ?? 1); i++) {
          ord++;
          await r.sets.insert({
            workoutId: row.id,
            exerciseKey: s.key,
            planItemId: null,
            ord,
            kind: s.kind ?? "work",
            groupLabel: null,
            loadG: s.loadG,
            reps: s.reps,
            durationS: null,
            distanceM: null,
            rir: s.rir ?? 0,
            bodyweightG: null,
            completedAt: start + ord * 60_000,
          });
        }
      }
    }
    now = today;
  };
  return { ctx, run, seed };
}

const MONDAYS = [
  "2026-11-09",
  "2026-11-16",
  "2026-11-23",
  "2026-11-30",
  "2026-12-07",
  "2026-12-14",
];
const THURSDAYS = ["2026-11-12", "2026-11-19", "2026-11-26", "2026-12-03", "2026-12-10"];

/** 6 тижнів: пн — жим (щотижня +2,5 кг) і махи; чт — присід і тяга (+5 кг); вт 15 груд — 6 підходів присіду. */
function history(): SeedWorkout[] {
  const out: SeedWorkout[] = MONDAYS.map((date, i) => ({
    date,
    title: "Upper",
    sets: [
      { key: BENCH, loadG: 40_000, reps: 10, kind: "warmup" },
      { key: BENCH, loadG: 80_000 + i * 2_500, reps: 8, sets: 3 },
      { key: RAISE, loadG: 10_000, reps: 12, sets: 3 },
    ],
  }));
  THURSDAYS.forEach((date, i) => {
    out.push({
      date,
      title: "Lower",
      sets: [
        { key: SQUAT, loadG: 100_000 + i * 5_000, reps: 5, sets: 3 },
        { key: DEADLIFT, loadG: 140_000 + i * 5_000, reps: 5 },
        ...(date === "2026-12-10" ? [{ key: CALF, loadG: 50_000, reps: 15, sets: 3 }] : []),
      ],
    });
  });
  out.push({
    date: "2026-12-15",
    title: "Legs",
    sets: [{ key: SQUAT, loadG: 120_000, reps: 5, sets: 6 }],
  });
  // Не йдуть в історію: покинуте тренування з «рекордом» і пропущене.
  out.push({
    date: "2026-12-11",
    title: "Abandoned",
    status: "abandoned",
    sets: [{ key: BENCH, loadG: 200_000, reps: 5 }],
  });
  out.push({ date: "2026-12-12", title: "Skipped", status: "skipped", sets: [] });
  return out;
}

describe("sport.analytics.*", () => {
  it("returns empty analytics without history", async () => {
    const h = await harness();
    const ov = await h.run<AnalyticsOverview>("sport.analytics.overview", { range: "4w" });
    expect(ov).toMatchObject({ workouts: 0, streak: 0, prCount: 0, doneRatio: null });
    expect(ov.strength).toMatchObject({ lifts: [], currentG: null, changeG: null });
    expect(ov.volume).toHaveLength(4);
    const ex = await h.run<AnalyticsExercise>("sport.analytics.exercise", {});
    expect(ex).toMatchObject({ key: null, points: [], current: null, totalWorkouts: 0 });
    const muscles = await h.run<AnalyticsMuscles>("sport.analytics.muscles", {});
    expect(muscles.muscles.every((m) => m.sets === 0 && m.heat === 0 && !m.recovering)).toBe(true);
    const prs = await h.run<{ total: number }>("sport.analytics.prs", {});
    expect(prs.total).toBe(0);
    await expect(h.run("sport.analytics.exercise", { key: "fedb:Nope" })).rejects.toThrow(
      /not found/,
    );
  });

  it("builds the overview: streak, workouts, PRs, strength sum and weekly volume", async () => {
    const h = await harness();
    await h.seed(history());
    const ov = await h.run<AnalyticsOverview>("sport.analytics.overview", { range: "4w" });
    expect(ov.from).toBe("2026-11-23");
    expect(ov.to).toBe("2026-12-16");
    expect(ov.workouts).toBe(8);
    // Без плану — тиждень виконано, якщо було тренування: 6 тижнів поспіль.
    expect(ov.streak).toBe(6);
    expect(ov.doneRatio).toBe(1);
    // Жим 4 (кожен пн), присід 3 і тяга 3 (чт); обсяг присіду 15 груд — не «великий» рекорд.
    expect(ov.prCount).toBe(10);
    expect(ov.strength.lifts.map((l) => l.key)).toEqual([BENCH, SQUAT, DEADLIFT]);
    expect(ov.strength.points.map((p) => p.weekStart)).toEqual([
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    const sum = (b: number, s: number, d: number) =>
      (e1rm(b, 8) as number) + (e1rm(s, 5) as number) + (e1rm(d, 5) as number);
    // Тиждень 14 груд: жим 92,5; присід і тяга — з 10 груд (присід 15 груд 120 × 5 — той самий e1RM).
    expect(ov.strength.currentG).toBe(sum(92_500, 120_000, 160_000));
    expect(ov.strength.points[0]?.valueG).toBe(sum(85_000, 110_000, 150_000));
    expect(ov.strength.changeG).toBe(sum(92_500, 120_000, 160_000) - sum(85_000, 110_000, 150_000));
    const last = ov.volume.at(-1);
    expect(last).toMatchObject({ weekStart: "2026-12-14", workouts: 2, deload: false });
    expect(last?.volume).toBe(3 * 92_500 * 8 + 3 * 10_000 * 12 + 6 * 120_000 * 5);

    const all = await h.run<AnalyticsOverview>("sport.analytics.overview", { range: "all" });
    expect(all.from).toBe("2026-11-09");
    expect(all.workouts).toBe(12);
    expect(all.totalWorkouts).toBe(12);
    expect(ov.totalWorkouts).toBe(12);
  });

  it("counts done ratio and streak against the active plan", async () => {
    const h = await harness();
    const plan = await createPlan(h.ctx, {
      name: "Three days",
      lengthWeeks: 4,
      weeks: [],
      days: [1, 4, 6].map((weekday) => ({
        key: `d${weekday}`,
        name: `Day ${weekday}`,
        weekday,
        items: [{ exerciseKey: BENCH, sets: 3, repsMin: 6, repsMax: 8 }],
      })),
    });
    await h.run("sport.plan.activate", { id: plan.id, startDate: "2026-11-09" });
    await h.seed(history());
    const ov = await h.run<AnalyticsOverview>("sport.analytics.overview", { range: "4w" });
    // 2 з 3 днів у завершених тижнях 23 лист, 30 лист, 7 груд; поточний тиждень не рахується.
    expect(ov.doneRatio).toBeCloseTo(6 / 9);
    expect(ov.streak).toBe(0);
    const c = await h.run<AnalyticsConsistency>("sport.analytics.consistency", { weeks: 4 });
    expect(c.weeks.map((w) => w.status)).toEqual(["missed", "missed", "missed", "in_progress"]);
  });

  it("shows consistency days with volume heat", async () => {
    const h = await harness();
    await h.seed(history());
    const c = await h.run<AnalyticsConsistency>("sport.analytics.consistency", {});
    expect(c.from).toBe("2026-08-03");
    expect(c.weeks).toHaveLength(20);
    expect(c).toMatchObject({ streak: 6, bestStreak: 6, doneWeeks: 6 });
    expect(c.days).toHaveLength(12);
    expect(c.days.some((d) => d.date === "2026-12-11" || d.date === "2026-12-12")).toBe(false);
    expect(Math.max(...c.days.map((d) => d.level))).toBe(4);
    expect(c.days.every((d) => d.level >= 1 && d.workoutIds.length === 1)).toBe(true);
  });

  it("charts one exercise with metrics, PR markers and rep records", async () => {
    const h = await harness();
    await h.seed(history());
    const auto = await h.run<AnalyticsExercise>("sport.analytics.exercise", { range: "4w" });
    expect(auto.key).toBe(BENCH);
    expect(auto.metric).toBe("e1rm");
    expect(auto).toMatchObject({ workouts: 4, totalWorkouts: 6, firstDate: "2026-11-09" });
    expect(auto.points.map((p) => p.date)).toEqual(MONDAYS.slice(2));
    expect(auto.points.every((p) => p.pr)).toBe(true);
    expect(auto.current).toBe(e1rm(92_500, 8));
    expect(auto.change).toBe((e1rm(92_500, 8) as number) - (e1rm(85_000, 8) as number));
    expect(auto.bestSet).toMatchObject({ loadG: 92_500, reps: 8, date: "2026-12-14" });
    expect(auto.maxLoad).toMatchObject({ loadG: 92_500, date: "2026-12-14" });
    // Покинуте тренування (200 кг) не враховано.
    expect(auto.bestE1rmG).toBe(e1rm(92_500, 8));
    expect(auto.repRecords.map((r) => r.loadG)).toEqual([92_500, 92_500, 92_500, 92_500, null]);
    expect(auto.weeklySets.map((w) => w.sets)).toEqual([3, 3, 3, 3]);
    expect(auto.recent).toHaveLength(5);
    expect(auto.recent[0]).toMatchObject({ date: "2026-12-14", title: "Upper" });
    expect(auto.recent[0]?.sets.map((s) => s.kind)).toEqual(["warmup", "work", "work", "work"]);

    const best = await h.run<AnalyticsExercise>("sport.analytics.exercise", {
      key: BENCH,
      metric: "best",
      range: "all",
    });
    expect(best.points.map((p) => p.value)).toEqual([
      80_000, 82_500, 85_000, 87_500, 90_000, 92_500,
    ]);
    // Перше тренування — точка відліку, не рекорд.
    expect(best.points.map((p) => p.pr)).toEqual([false, true, true, true, true, true]);
    const reps = await h.run<AnalyticsExercise>("sport.analytics.exercise", {
      key: BENCH,
      metric: "reps",
    });
    expect(reps.points.every((p) => p.value === 8 && !p.pr)).toBe(true);
    const vol = await h.run<AnalyticsExercise>("sport.analytics.exercise", {
      key: SQUAT,
      metric: "volume",
      range: "4w",
    });
    expect(vol.points.at(-1)).toMatchObject({
      date: "2026-12-15",
      value: 6 * 120_000 * 5,
      pr: true,
    });

    // Понад 12 повторів: e1RM недоступний — типова метрика «Найкращий підхід».
    const calf = await h.run<AnalyticsExercise>("sport.analytics.exercise", { key: CALF });
    expect(calf).toMatchObject({ e1rmAvailable: false, metric: "best", current: 50_000 });
    expect(calf.bestSet).toMatchObject({ loadG: 50_000, e1rmG: null });

    // Вправа без історії — порожній ряд, але з карткою вправи.
    const fresh = await h.run<AnalyticsExercise>("sport.analytics.exercise", {
      key: "fedb:Pullups",
    });
    expect(fresh.exercise?.key).toBe("fedb:Pullups");
    expect(fresh.points).toEqual([]);
  });

  it("lists exercises done with frequency and best e1RM", async () => {
    const h = await harness();
    await h.seed(history());
    const r = await h.run<{ items: AnalyticsExerciseRow[] }>("sport.analytics.exercises", {
      range: "4w",
    });
    // Однакова частота — свіжіша першою (присід 15 груд), далі за ключем.
    expect(r.items.map((i) => i.key)).toEqual([SQUAT, BENCH, RAISE, DEADLIFT, CALF]);
    expect(r.items[1]).toMatchObject({ workouts: 4, lastDate: "2026-12-14" });
    expect(r.items[1]?.bestE1rmG).toBe(e1rm(92_500, 8));
    // Поточний e1RM — останнє тренування, приріст — від першого за період.
    expect(r.items[1]?.e1rmG).toBeGreaterThan(0);
    expect(r.items[1]?.e1rmG).toBeLessThanOrEqual(r.items[1]?.bestE1rmG ?? 0);
    expect(r.items[1]?.changeG).toBeGreaterThan(0);
    expect(r.items.find((i) => i.key === CALF)).toMatchObject({
      bestE1rmG: null,
      e1rmG: null,
      changeG: null,
    });
  });

  it("maps muscles: weekly sets, heat, recovery, lagging and exercises", async () => {
    const h = await harness();
    await h.seed(history());
    const week = await h.run<AnalyticsMuscles>("sport.analytics.muscles", { range: "week" });
    const m = (r: AnalyticsMuscles, id: string) => r.muscles.find((x) => x.muscle === id);
    expect(week.target).toEqual({ min: 10, max: 20 });
    // Присід 3 (10 груд) + 6 (15 груд) + тяга 0,5 як допоміжний.
    expect(m(week, "quads")).toMatchObject({ sets: 9.5, heat: 2, recentSets: 6, recovering: true });
    expect(m(week, "quads")?.exercises.map((e) => [e.key, e.sets])).toEqual([
      [SQUAT, 9],
      [DEADLIFT, 0.5],
    ]);
    expect(m(week, "chest")).toMatchObject({ sets: 3, heat: 1, recovering: false, lagging: true });
    expect(m(week, "delts")?.sets).toBe(4.5);
    expect(m(week, "forearms")?.lagging).toBe(false);
    expect(week.lagging.slice(0, 3)).toEqual(["biceps", "abs", "lats"]);

    const rec = await h.run<AnalyticsMuscles>("sport.analytics.muscles", { range: "recovery" });
    expect(m(rec, "quads")).toMatchObject({ sets: 6, heat: 3, recovering: true });
    expect(m(rec, "chest")).toMatchObject({ sets: 3, heat: 2 });
    expect(m(rec, "lowerback")).toMatchObject({ sets: 3, heat: 2 });

    const four = await h.run<AnalyticsMuscles>("sport.analytics.muscles", { range: "4w" });
    // 28 днів: присід 4 × 3 + 6 = 18 → 4,5 на тиждень; тяга 4 × 0,5 → 0,5.
    expect(m(four, "quads")?.sets).toBe(5);
    expect(m(four, "obliques")?.sets).toBe(m(four, "abs")?.sets);
  });

  it("lists records by month with kinds and filters", async () => {
    const h = await harness();
    await h.seed(history());
    const all = await h.run<{ total: number; items: PrRow[] }>("sport.analytics.prs", {
      range: "4w",
    });
    // «Усі» — нові e1RM або вага (як плитка Огляду); обсяг присіду 15 груд — лише у фільтрі.
    expect(all.total).toBe(10);
    expect(all.items[0]).toMatchObject({
      exerciseKey: BENCH,
      kind: "e1rm",
      date: "2026-12-14",
      workoutTitle: "Upper",
    });
    const volume = await h.run<{ items: PrRow[] }>("sport.analytics.prs", {
      range: "4w",
      kind: "volume",
    });
    expect(volume.items[0]).toMatchObject({ exerciseKey: SQUAT, date: "2026-12-15", set: null });
    const bench = all.items.find((p) => p.exerciseKey === BENCH);
    expect(bench).toMatchObject({ kind: "e1rm", date: "2026-12-14", value: e1rm(92_500, 8) });
    expect(bench?.set).toMatchObject({ loadG: 92_500, reps: 8 });
    expect(bench?.nameUk).toBeTruthy();
    const loads = await h.run<{ items: PrRow[] }>("sport.analytics.prs", {
      range: "all",
      kind: "load",
    });
    expect(loads.items.every((p) => p.kind === "load")).toBe(true);
    // Жим 5 (з 16 лист), присід 4, тяга 4.
    expect(loads.items).toHaveLength(13);
    expect(loads.items.find((p) => p.exerciseKey === BENCH)?.previous).toBe(90_000);
  });
});
