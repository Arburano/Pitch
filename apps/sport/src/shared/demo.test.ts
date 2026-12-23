import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import {
  isoWeekday,
  type PlanDetail,
  type SportCtx,
  sportCommands,
  type TodayResult,
  type WorkoutDetail,
} from "@study/sport-module";
import { describe, expect, it } from "vitest";
import { seedDemo } from "./data";
import { DEMO_DAYS, DEMO_HISTORY_WEEKS, demoHistory, demoPlanDraft, demoStartDate } from "./demo";

const TODAY = "2026-12-16"; // середа

describe("demo history", () => {
  const history = demoHistory(TODAY);

  it("covers ~20 weeks before today on the plan weekdays", () => {
    expect(demoStartDate(TODAY)).toBe("2026-07-27");
    expect(history.every((w) => w.date < TODAY)).toBe(true);
    const done = history.filter((w) => w.status === "done");
    expect(done.length).toBeGreaterThan(DEMO_HISTORY_WEEKS * 4 * 0.85);
    for (const w of history) {
      const day = DEMO_DAYS.find((d) => d.key === w.dayKey);
      expect(isoWeekday(w.date)).toBe(day?.weekday);
    }
    expect(history.filter((w) => w.status === "skipped")).toHaveLength(2);
  });

  it("progresses the main lifts and deloads every sixth week", () => {
    const top = (w: (typeof history)[number], key: string) =>
      Math.max(
        0,
        ...w.sets.filter((s) => s.exerciseKey === key && s.kind === "work").map((s) => s.loadG),
      );
    const bench = history.filter(
      (w) => w.dayKey === "upper-a" && w.status === "done" && w.week !== 6,
    );
    const first = bench[0];
    const last = bench.at(-1);
    if (!first || !last) throw new Error("no bench sessions");
    expect(top(last, DEMO_DAYS[0]?.items[0]?.key ?? "")).toBeGreaterThan(
      top(first, DEMO_DAYS[0]?.items[0]?.key ?? ""),
    );
    const deload = history.find((w) => w.week === 6 && w.status === "done");
    expect(
      deload?.sets.every((s) => s.kind !== "warmup" && (s.rir === 4 || s.kind === "drop")),
    ).toBe(true);
  });

  it("is deterministic", () => {
    expect(demoHistory(TODAY)).toEqual(history);
  });

  it("builds a 4-day plan the module accepts", () => {
    const d = demoPlanDraft();
    expect(d.days).toHaveLength(4);
    expect(d.lengthWeeks).toBe(6);
  });
});

describe("seedDemo", () => {
  it("writes the plan and history through the module, so today and PRs work", async () => {
    const clock = { at: null as number | null };
    const now = () => clock.at ?? Date.parse(`${TODAY}T08:00:00Z`);
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now });
    const ctx: SportCtx = { store, now: () => new Date(now()), timeZone: "Europe/Kyiv" };
    const registry = new Registry(sportCommands);
    const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
      const r = await registry.invoke(id, input, ctx, { caller: "user" });
      if (r.status !== "done") throw new Error("not done");
      return r.output as T;
    };
    await run("sport.setup");
    await seedDemo(ctx, run, clock, TODAY);
    expect(clock.at).toBeNull();

    const plan = await run<PlanDetail>("sport.plan.active");
    expect(plan.days.map((d) => d.nameUk)).toEqual(["Верх A", "Низ A", "Верх B", "Низ B"]);

    const today = await run<TodayResult>("sport.workout.today", { date: TODAY });
    expect(today.status).toBe("train");
    expect(today.day?.nameUk).toBe("Низ A");
    expect(today.week?.week).toBe(3);
    expect(today.strip[0]?.state).toBe("done");
    const squat = today.day?.items[0]?.suggestion;
    expect(squat?.last).not.toBeNull();
    expect(squat?.loadG).toBeGreaterThan(80_000);

    const list = await run<{ total: number; items: { id: string; status: string }[] }>(
      "sport.workout.list",
      { limit: 200 },
    );
    expect(list.total).toBeGreaterThan(70);
    let prs = 0;
    for (const w of list.items.filter((x) => x.status === "done").slice(0, 12)) {
      prs += (await run<WorkoutDetail>("sport.workout.get", { id: w.id })).prs.length;
    }
    expect(prs).toBeGreaterThan(0);
  }, 60_000);
});
