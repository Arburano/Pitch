import { Registry } from "@study/commands";
import { createRepository, openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import {
  demoteDefaultSettings,
  type PlanView,
  SPORT_SYNC_TABLES,
  type SportCtx,
  type SportSettings,
  sportCommands,
} from "@study/sport-module";
import { createSyncController } from "@study/sync";
import { createDemoConnector, DEMO_SYNC_KEY } from "@study/sync/demo";
import { describe, expect, it } from "vitest";
import type { DayPlanResult, PresenceResult, SportToday } from "./index";
import { WORKSPACE_SYNC_TABLES, type WorkspaceCtx, workspaceCommands } from "./index";
import { readSportDay } from "./sport";

type Server = ReturnType<typeof createDemoConnector>;
const URL = "https://script.google.com/macros/s/abc/exec";
const TZ = "Europe/Kyiv";
const clock = { now: 0 };
const at = (iso: string) => {
  clock.now = Date.parse(`${iso}:00+02:00`);
};

/** Застосунок на пристрої: своя база, спільний сервер. */
async function app(kind: "sport" | "workspace", server: Server) {
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => clock.now });
  const ctx = { store, now: () => new Date(clock.now), timeZone: TZ };
  const registry = new Registry<SportCtx & WorkspaceCtx>([
    ...(kind === "sport" ? sportCommands : workspaceCommands),
  ] as never);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const keys = new Map<string, string>();
  const sync = createSyncController({
    app: kind,
    store,
    urlMeta: "sync_url",
    tables: kind === "sport" ? SPORT_SYNC_TABLES : WORKSPACE_SYNC_TABLES,
    secrets: {
      get: async (k) => keys.get(k) ?? null,
      set: async (k, v) => void (v ? keys.set(k, v) : keys.delete(k)),
    },
    transport: server,
  });
  await sync.load();
  await sync.configure(URL, DEMO_SYNC_KEY);
  return {
    store,
    ctx,
    run,
    sync: async () => {
      const r = await sync.syncNow();
      expect(sync.getState().error).toBeNull();
      return r;
    },
  };
}

/** Sport із планом «пн — Верх, вт — Низ, сб — Верх» і Workspace, синхронізовані. */
async function both(weekdays: (number | null)[] = [1, 2, 6], startDate = "2026-12-14") {
  at("2026-12-20T12:00");
  const server = createDemoConnector({ delayMs: 0 });
  const sport = await app("sport", server);
  const ws = await app("workspace", server);
  await sport.run("sport.setup");
  const plan = await sport.run<PlanView>("sport.plan.starter.create", { id: "upper-lower" });
  const days = createRepository(sport.store, schema.spPlanDay);
  const rows = (await days.list()).sort((a, b) => a.ord - b.ord);
  for (const [i, d] of rows.entries()) {
    if (i < weekdays.length) {
      await days.update(d.id, {
        weekday: weekdays[i] ?? null,
        nameUk: ["Верх", "Низ", "Плечі"][i],
      });
    } else await days.remove(d.id);
  }
  await sport.run("sport.plan.activate", { id: plan.id, startDate });
  const pass = async () => {
    await sport.sync();
    await ws.sync();
  };
  await pass();
  const gym = async (date?: string) => {
    const p = await ws.run<DayPlanResult>("ws.day.plan", date ? { date } : {});
    return p.blocks.filter((b) => b.kind === "gym").map((b) => [b.label, b.start, b.end, b.sport]);
  };
  return { sport, ws, pass, gym, dayIds: rows.map((r) => r.id) };
}

describe("Sport → sync → day plan", () => {
  it("plan days become gym blocks, rest days free the slot", async () => {
    const { ws, gym } = await both();
    // Перший виклик на пристрої: шаблону ще немає — час усе одно з нього.
    at("2026-12-21T08:00");
    expect(await ws.run<SportToday>("ws.sport.today")).toEqual({
      state: "planned",
      label: "Верх",
      start: "18:45",
      end: "20:00",
    });
    expect(await gym("2026-12-21")).toEqual([["Верх", "18:45", "20:00", "planned"]]);
    // Вівторок: у шаблоні спортзалу немає, а навчання на цей час поступається.
    expect(await gym("2026-12-22")).toEqual([["Низ", "18:45", "20:00", "planned"]]);
    const tue = await ws.run<DayPlanResult>("ws.day.plan", { date: "2026-12-22" });
    expect(tue.blocks.some((b) => b.id === "wd-free-nogym")).toBe(false);
    // Середа: у шаблоні спортзал, у Sport — відпочинок.
    expect(await gym("2026-12-23")).toEqual([]);
    const wed = await ws.run<DayPlanResult>("ws.day.plan", { date: "2026-12-23" });
    expect(wed.blocks.some((b) => b.id === "wd-free-nogym")).toBe(true);
    // Субота: слоту немає — останній вільний блок, що вміщає.
    expect(await gym("2026-12-26")).toEqual([["Плечі", "16:00", "17:15", "planned"]]);
  });

  it("a started and finished workout moves the block to its real time", async () => {
    const { sport, ws, pass, gym } = await both();
    at("2026-12-21T18:10");
    await sport.run("sport.workout.start");
    await pass();
    expect(await gym()).toEqual([["Верх", "18:10", "19:25", "active"]]);
    at("2026-12-21T18:50");
    expect(await ws.run<PresenceResult>("ws.day.presence")).toMatchObject({
      state: "busy",
      block: { kind: "gym", label: "Верх" },
    });
    expect(await ws.run<SportToday>("ws.sport.today")).toMatchObject({
      state: "active",
      start: "18:10",
    });
    at("2026-12-21T19:07");
    await sport.run("sport.workout.finish");
    await pass();
    expect(await gym()).toEqual([["Верх", "18:10", "19:10", "done"]]);
    // Наступного разу — звична тривалість.
    expect(await gym("2026-12-28")).toEqual([["Верх", "18:45", "19:45", "planned"]]);
  });

  it("a forgotten session is capped; it does not leak into the next day", async () => {
    const { sport, pass, gym } = await both();
    at("2026-12-21T12:00");
    await sport.run("sport.workout.start");
    await pass();
    at("2026-12-21T22:00");
    expect(await gym()).toEqual([["Верх", "12:00", "15:00", "active"]]);
    expect(await gym("2026-12-22")).toEqual([["Низ", "18:45", "20:00", "planned"]]);
  });

  it("skipped or done earlier this week — no block; a backdated log keeps the slot", async () => {
    const { sport, pass, gym, dayIds } = await both();
    at("2026-12-21T09:00");
    await sport.run("sport.workout.skip");
    await sport.run("sport.workout.start", { dayId: dayIds[1] });
    at("2026-12-21T10:00");
    await sport.run("sport.workout.finish");
    await pass();
    expect(await gym("2026-12-22")).toEqual([]);

    at("2026-12-24T21:00");
    await sport.run("sport.workout.start", { free: true, title: "Басейн", date: "2026-12-23" });
    await sport.run("sport.workout.finish");
    await pass();
    expect(await gym("2026-12-23")).toEqual([["Басейн", "18:45", "20:00", "done"]]);
  });

  it("the owner's own gym block of the day wins over the plan, not over a real workout", async () => {
    const { sport, ws, pass, gym } = await both();
    at("2026-12-21T09:00");
    const blocks = [
      { id: "g", kind: "gym", start: "20:00", end: "21:00", label: "Зал" },
      { id: "f", kind: "free", start: "18:00", end: "19:00" },
    ];
    await ws.run("ws.day.blocks.set", { date: "2026-12-21", blocks });
    expect(await gym()).toEqual([["Зал", "20:00", "21:00", undefined]]);
    at("2026-12-21T19:30");
    await sport.run("sport.workout.start");
    await pass();
    expect(await gym()).toEqual([["Верх", "19:30", "20:45", "active"]]);
  });

  it("a rotation plan names the template's gym slot and picks no days", async () => {
    const { gym } = await both([null, null, null]);
    at("2026-12-21T08:00");
    expect(await gym()).toEqual([["Верх", "18:45", "20:00", "planned"]]);
    expect(await gym("2026-12-22")).toEqual([]);
    expect(await gym("2026-12-23")).toEqual([["Спортзал", "18:45", "20:00", "planned"]]);
  });

  it("without data, or before the plan starts, the template stays", async () => {
    const { ws, gym } = await both([1, 2, 6], "2026-12-28");
    expect(await gym("2026-12-21")).toEqual([["Спортзал", "18:45", "20:00", undefined]]);
    const empty = await app("workspace", createDemoConnector({ delayMs: 0 }));
    expect(await readSportDay(empty.ctx, "2026-12-21")).toBeNull();
    expect(await empty.run("ws.sport.today")).toBeNull();
    // Workspace даних Sport не пише.
    const waiting = await ws.store.db.select().from(schema.syncOutbox).all();
    expect(waiting.map((x) => x.tableName).filter((n) => n.startsWith("sp_"))).toEqual([]);
    expect(await createRepository(ws.store, schema.spWorkout).list()).toEqual([]);
  });
});

describe("two Sport devices", () => {
  it("a later fresh install gets plans, sets and changed settings, and overwrites nothing", async () => {
    at("2026-12-20T12:00");
    const server = createDemoConnector({ delayMs: 0 });
    const pc = await app("sport", server);
    await pc.run("sport.setup");
    const rest = { compoundS: 200, isolationS: 60 };
    await pc.run("sport.settings.set", { key: "restDefaults", value: rest });
    const plan = await pc.run<PlanView>("sport.plan.starter.create", { id: "upper-lower" });
    await pc.run("sport.plan.activate", { id: plan.id });
    const { workout } = await pc.run<{ workout: { id: string } }>("sport.workout.start");
    const key = "fedb:Barbell_Squat";
    await pc.run("sport.set.log", { exerciseKey: key, weight: 100, reps: 5 });
    await pc.sync();

    at("2026-12-22T12:00");
    const phone = await app("sport", server);
    await phone.run("sport.setup");
    await demoteDefaultSettings(phone.ctx);
    await phone.sync();
    const settings = () => phone.run<SportSettings>("sport.settings.get");
    expect((await settings()).restDefaults).toEqual(rest);
    expect(await phone.run("sport.plan.active")).toMatchObject({ id: plan.id });
    const got = await phone.run<{ setCount: number }>("sport.workout.get", { id: workout.id });
    expect(got.setCount).toBe(1);
    await pc.sync();
    expect((await pc.run<SportSettings>("sport.settings.get")).restDefaults).toEqual(rest);
  });
});
