import { type AgentCtx, agentCommands } from "@study/agent-module";
import { Registry } from "@study/commands";
import { createRepository, openStore, schema } from "@study/db";
import { createSyncController, type SyncController } from "@study/sync";
import { createDemoConnector, DEMO_SYNC_KEY } from "@study/sync/demo";
import {
  type DayTemplateView,
  demoteDefaultTemplates,
  type PresenceResult,
  type TaskView,
  WORKSPACE_SYNC_TABLES,
  type WorkspaceCtx,
  workspaceCommands,
} from "@study/workspace-module";
import initSqlJs from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPersistedSql } from "../platform/sqlPersist";
import { PUSH_DELAY_MS, RESUME_GAP_MS, startAutoSync } from "./autoSync";

const URL = "https://script.google.com/macros/s/abc/exec";
const T0 = Date.parse("2026-12-22T08:00:00Z");

/** sql.js у пам'яті (як браузерне демо), без збереження. */
async function executor() {
  const SQL = await initSqlJs();
  const none = { load: async () => null, save: async () => {} };
  return createPersistedSql(new SQL.Database(), none, { delayMs: 60_000 }).executor;
}

async function device(kind: string, transport: ReturnType<typeof createDemoConnector>, now = T0) {
  const clock = { now };
  const store = await openStore(await executor(), { deviceKind: kind, now: () => clock.now });
  const ctx: WorkspaceCtx = { store, now: () => new Date(clock.now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const keys = new Map<string, string>();
  const sync = createSyncController({
    app: "workspace",
    store,
    urlMeta: "workspace_sync_url",
    tables: WORKSPACE_SYNC_TABLES,
    secrets: {
      get: async (k) => keys.get(k) ?? null,
      set: async (k, v) => void (v ? keys.set(k, v) : keys.delete(k)),
    },
    transport,
  });
  await sync.load();
  await sync.configure(URL, DEMO_SYNC_KEY);
  const pass = async () => {
    const r = await sync.syncNow();
    expect(sync.getState().error).toBeNull();
    return r;
  };
  return { store, ctx, run, sync: pass, clock };
}

const weekdays = (list: DayTemplateView[]) => list.find((t) => t.weekdays.includes(1));

describe("two devices", () => {
  it("tasks, the timer and «What I'm doing» reach the other one", async () => {
    const server = createDemoConnector();
    const pc = await device("pc", server);
    const phone = await device("android", server);
    const task = await pc.run<TaskView>("ws.task.add", { title: "Звіт" });
    await pc.run("ws.timer.start", { taskId: task.id });
    await pc.sync();
    expect((await phone.sync())?.pulled).toBeGreaterThan(1);
    expect(await phone.run("ws.timer.current")).toMatchObject({ taskTitle: "Звіт" });

    phone.clock.now += 60_000;
    await phone.run("ws.timer.stop");
    await phone.run("ws.task.complete", { id: task.id });
    await phone.run("ws.checkin.add", { kind: "rest" });
    await phone.sync();
    pc.clock.now += 120_000;
    await pc.sync();
    expect(await pc.run("ws.timer.current")).toBeNull();
    expect(await pc.run<TaskView>("ws.task.get", { id: task.id })).toMatchObject({
      status: "done",
    });
    expect((await pc.run<PresenceResult>("ws.day.presence")).reason).toBe("rest");
    // Усе розійшлося: далі ніхто нічого не шле.
    await phone.sync();
    expect(await phone.sync()).toMatchObject({ pushed: 0, pulled: 0 });
    expect(await pc.sync()).toMatchObject({ pushed: 0, pulled: 0 });
  });

  it("a fresh install does not overwrite the edited day template", async () => {
    const server = createDemoConnector();
    const pc = await device("pc", server);
    await pc.run("ws.day.setup");
    const mine = weekdays(await pc.run<DayTemplateView[]>("ws.day.template.list"));
    await pc.run("ws.day.template.set", { id: mine?.id, name: "Мої будні", wakeTime: "06:30" });
    await pc.sync();

    const phone = await device("android", server, T0 + 86_400_000);
    await phone.run("ws.day.setup");
    await phone.sync();
    const there = await phone.run<DayTemplateView[]>("ws.day.template.list");
    expect(weekdays(there)).toMatchObject({ id: mine?.id, name: "Мої будні", wakeTime: "06:30" });
    pc.clock.now += 86_400_000;
    await pc.sync();
    expect(weekdays(await pc.run<DayTemplateView[]>("ws.day.template.list"))?.name).toBe(
      "Мої будні",
    );
  });

  it("the same for defaults created before sync existed; edited ones keep their version", async () => {
    const server = createDemoConnector();
    const pc = await device("pc", server);
    await pc.run("ws.day.setup");
    const [a, b] = await pc.run<DayTemplateView[]>("ws.day.template.list");
    const repo = createRepository(pc.store, schema.wsDayTemplate);
    const { wsDayTemplate } = schema;
    // Як у старій базі: звичайний rev.
    const rev = pc.store.clock.tick();
    await pc.store.db.update(wsDayTemplate).set({ rev });
    pc.clock.now += 1000;
    await pc.run("ws.day.template.set", { id: b?.id, name: "Мої" });
    const edited = (await repo.get(b?.id ?? ""))?.rev;
    await demoteDefaultTemplates(pc.ctx);
    expect((await repo.get(a?.id ?? ""))?.rev).toMatch(/^0{13}-/);
    expect((await repo.get(b?.id ?? ""))?.rev).toBe(edited);
  });

  it("agent conversations sync; Sport is only read", async () => {
    const server = createDemoConnector();
    const pc = await device("pc", server);
    const phone = await device("android", server);
    await createRepository(pc.store, schema.agentThread).insert({ title: "План" });
    // Чужий застосунок у тій самій таблиці Google.
    const workout = { title: "Верх", localDate: "2026-12-22", startedAt: T0 };
    await createRepository(pc.store, schema.spWorkout).insert(workout);
    await createRepository(pc.store, schema.spSet).insert({
      workoutId: "w",
      exerciseKey: "bench",
      ord: 0,
    } as never);
    await createRepository(pc.store, schema.finAccount).insert({
      name: "Card",
      kind: "card",
      currency: "UAH",
    });
    await pc.sync();
    await phone.sync();
    const agent = new Registry(agentCommands);
    const threads = await agent.invoke("agent.thread.list", {}, phone.ctx as unknown as AgentCtx, {
      caller: "user",
    });
    expect(JSON.stringify(threads)).toContain("План");
    expect(await createRepository(phone.store, schema.spWorkout).list()).toHaveLength(1);
    expect(await createRepository(phone.store, schema.spSet).list()).toHaveLength(0);
    expect(await createRepository(phone.store, schema.finAccount).list()).toHaveLength(0);
  });
});

describe("startAutoSync", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const fake = () => {
    const state = { pending: 1, syncing: false };
    const syncNow = vi.fn(async () => null);
    const sync = { syncNow, getState: () => state, refreshPending: async () => {} };
    return { state, syncNow, auto: startAutoSync(sync as unknown as SyncController) };
  };

  it("syncs at the start, a minute after the last change and hourly", async () => {
    const { state, syncNow, auto } = fake();
    expect(syncNow).toHaveBeenCalledTimes(1);
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1);
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1);
    expect(syncNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(syncNow).toHaveBeenCalledTimes(2);
    // Чужі зміни теж перечитують екрани, але відправляти нічого.
    state.pending = 0;
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 2);
    expect(syncNow).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(syncNow).toHaveBeenCalledTimes(3);
    auto.stop();
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(syncNow).toHaveBeenCalledTimes(3);
  });

  it("a change made during a session waits for the next one; returning is not too often", async () => {
    const { state, syncNow, auto } = fake();
    state.syncing = true;
    auto.changed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(syncNow).toHaveBeenCalledTimes(1);
    state.syncing = false;
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(syncNow).toHaveBeenCalledTimes(2);
    auto.resumed();
    expect(syncNow).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RESUME_GAP_MS);
    auto.resumed();
    expect(syncNow).toHaveBeenCalledTimes(3);
    auto.stop();
  });
});
