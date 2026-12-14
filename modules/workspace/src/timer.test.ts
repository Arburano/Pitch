import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  clippedMs,
  elapsedMs,
  type Project,
  type ReviewSummary,
  type TaskView,
  type TimeEntry,
  type TimeEntryView,
  type TimerView,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
} from "./index";

const MIN = 60_000;

async function harness(opts: { now?: string; timeZone?: string } = {}) {
  let now = Date.parse(opts.now ?? "2026-12-14T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: WorkspaceCtx = {
    store,
    now: () => new Date(now),
    timeZone: opts.timeZone ?? "Europe/Kyiv",
  };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  return {
    store,
    ctx,
    registry,
    run,
    at: (iso: string) => {
      now = Date.parse(iso);
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const entry = (p: Partial<TimeEntry>): TimeEntry =>
  ({
    startedAt: "2026-12-14T10:00:00.000Z",
    endedAt: null,
    pausedMs: 0,
    pausedAt: null,
    ...p,
  }) as TimeEntry;

describe("elapsedMs / clippedMs", () => {
  const t0 = Date.parse("2026-12-14T10:00:00Z");
  it("subtracts total and current pause", () => {
    expect(elapsedMs(entry({}), t0 + 30 * MIN)).toBe(30 * MIN);
    expect(elapsedMs(entry({ pausedMs: 5 * MIN }), t0 + 30 * MIN)).toBe(25 * MIN);
    expect(
      elapsedMs(entry({ pausedMs: 5 * MIN, pausedAt: "2026-12-14T10:20:00.000Z" }), t0 + 30 * MIN),
    ).toBe(15 * MIN);
    expect(elapsedMs(entry({ endedAt: "2026-12-14T10:10:00.000Z" }), t0 + 99 * MIN)).toBe(10 * MIN);
  });
  it("never goes negative and tolerates bad dates", () => {
    expect(elapsedMs(entry({ pausedMs: 99 * MIN }), t0 + MIN)).toBe(0);
    expect(elapsedMs(entry({ startedAt: "garbage" }), t0)).toBe(0);
  });
  it("clips to the window proportionally", () => {
    const e = entry({ endedAt: "2026-12-14T12:00:00.000Z", pausedMs: 30 * MIN }); // 90 min active / 120 wall
    expect(clippedMs(e, t0, t0 + 120 * MIN, t0)).toBe(90 * MIN);
    expect(clippedMs(e, t0 + 60 * MIN, t0 + 240 * MIN, t0)).toBe(45 * MIN);
    expect(clippedMs(e, t0 + 200 * MIN, t0 + 240 * MIN, t0)).toBe(0);
  });
});

describe("ws.timer.*", () => {
  it("starts a pomodoro in the task's project and reports remaining", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "Thesis" });
    const t = await h.run<TaskView>("ws.task.add", { title: "Chapter 1", projectId: p.id });
    const v = await h.run<TimerView>("ws.timer.start", { taskId: t.id });
    expect(v.entry).toMatchObject({
      kind: "pomodoro",
      plannedMinutes: 25,
      projectId: p.id,
      taskId: t.id,
      endedAt: null,
    });
    expect(v).toMatchObject({
      state: "running",
      taskTitle: "Chapter 1",
      projectName: "Thesis",
      overrun: false,
      otherActive: 0,
    });
    h.advance(10 * MIN);
    const c = await h.run<TimerView | null>("ws.timer.current");
    expect(c?.elapsedMs).toBe(10 * MIN);
    expect(c?.remainingMs).toBe(15 * MIN);
  });

  it("stopwatch has no remaining; explicit project overrides the task's", async () => {
    const h = await harness();
    const p1 = await h.run<Project>("ws.project.add", { name: "A" });
    const p2 = await h.run<Project>("ws.project.add", { name: "B" });
    const t = await h.run<TaskView>("ws.task.add", { title: "x", projectId: p1.id });
    const v = await h.run<TimerView>("ws.timer.start", {
      taskId: t.id,
      projectId: p2.id,
      kind: "stopwatch",
    });
    expect(v.entry.projectId).toBe(p2.id);
    expect(v.entry.plannedMinutes).toBeNull();
    expect(v.remainingMs).toBeNull();
  });

  it("rejects unknown task or project", async () => {
    const h = await harness();
    await expect(h.run("ws.timer.start", { taskId: "nope" })).rejects.toBeInstanceOf(
      WorkspaceError,
    );
    await expect(h.run("ws.timer.start", { projectId: "nope" })).rejects.toBeInstanceOf(
      WorkspaceError,
    );
  });

  it("starting stops the running entry first", async () => {
    const h = await harness();
    await h.run("ws.timer.start", { kind: "stopwatch" });
    h.advance(7 * MIN);
    await h.run("ws.timer.start", { kind: "stopwatch" });
    const list = await h.run<{ entries: TimeEntryView[] }>("ws.timer.list");
    expect(list.entries).toHaveLength(2);
    const old = list.entries.find((e) => !e.running);
    expect(old?.durationMs).toBe(7 * MIN);
    expect(list.entries.filter((e) => e.running)).toHaveLength(1);
  });

  it("pause / resume / stop sequences", async () => {
    const h = await harness();
    await h.run("ws.timer.start", { kind: "stopwatch" });
    h.advance(10 * MIN);
    const paused = await h.run<TimerView>("ws.timer.pause");
    expect(paused.state).toBe("paused");
    h.advance(20 * MIN);
    expect((await h.run<TimerView>("ws.timer.current")).elapsedMs).toBe(10 * MIN);
    await expect(h.run("ws.timer.pause")).rejects.toMatchObject({ code: "conflict" });
    const resumed = await h.run<TimerView>("ws.timer.resume");
    expect(resumed.state).toBe("running");
    expect(resumed.entry.pausedMs).toBe(20 * MIN);
    await expect(h.run("ws.timer.resume")).rejects.toMatchObject({ code: "conflict" });
    h.advance(5 * MIN);
    await h.run("ws.timer.pause");
    h.advance(MIN);
    await h.run("ws.timer.resume");
    h.advance(4 * MIN);
    const stopped = await h.run<TimeEntryView>("ws.timer.stop", { note: "done" });
    expect(stopped.durationMs).toBe(19 * MIN);
    expect(stopped.note).toBe("done");
    expect(await h.run("ws.timer.current")).toBeNull();
    await expect(h.run("ws.timer.stop")).rejects.toMatchObject({ code: "not_found" });
  });

  it("stop while paused folds the open pause", async () => {
    const h = await harness();
    await h.run("ws.timer.start", { kind: "stopwatch" });
    h.advance(10 * MIN);
    await h.run("ws.timer.pause");
    h.advance(30 * MIN);
    const s = await h.run<TimeEntryView>("ws.timer.stop");
    expect(s.pausedAt).toBeNull();
    expect(s.pausedMs).toBe(30 * MIN);
    expect(s.durationMs).toBe(10 * MIN);
    h.advance(60 * MIN);
    const list = await h.run<{ entries: TimeEntryView[] }>("ws.timer.list");
    expect(list.entries[0]?.durationMs).toBe(10 * MIN);
  });

  it("pomodoro keeps running past its plan and reports overrun", async () => {
    const h = await harness();
    await h.run("ws.timer.start", { minutes: 25 });
    h.advance(25 * MIN);
    let c = await h.run<TimerView>("ws.timer.current");
    expect(c).toMatchObject({ remainingMs: 0, overrunMs: 0, overrun: false });
    h.advance(3 * MIN);
    c = await h.run<TimerView>("ws.timer.current");
    expect(c).toMatchObject({
      remainingMs: 0,
      overrunMs: 3 * MIN,
      overrun: true,
      state: "running",
    });
    const s = await h.run<TimeEntryView>("ws.timer.stop");
    expect(s.durationMs).toBe(28 * MIN);
  });

  it("current picks the newest active entry and counts the others (two devices)", async () => {
    const h = await harness();
    await h.run("ws.timer.start", { kind: "stopwatch" });
    h.advance(MIN);
    // Запис «з іншого пристрою»: активний, інший deviceId, старт пізніше.
    h.advance(MIN);
    const { createRepository, schema } = await import("@study/db");
    await createRepository(h.store, schema.wsTimeEntry).insert({
      kind: "stopwatch",
      startedAt: h.ctx.now().toISOString(),
    });
    const remote = (await createRepository(h.store, schema.wsTimeEntry).list()).find(
      (e) => e.startedAt === h.ctx.now().toISOString(),
    );
    await h.store.db.run(
      (await import("drizzle-orm"))
        .sql`UPDATE ws_time_entry SET device_id = 'other' WHERE id = ${remote?.id}`,
    );
    const c = await h.run<TimerView>("ws.timer.current");
    expect(c.entry.id).toBe(remote?.id);
    expect(c.otherActive).toBe(1);
    // start зупиняє лише записи цього пристрою; віддалений лишається активним.
    await h.run("ws.timer.start", { kind: "stopwatch" });
    const list = await h.run<{ entries: TimeEntryView[] }>("ws.timer.list");
    expect(
      list.entries
        .filter((e) => e.running)
        .map((e) => e.deviceId)
        .sort(),
    ).toEqual(["other", h.store.deviceId].sort());
  });

  it("adds manual entries and deletes", async () => {
    const h = await harness();
    const e = await h.run<TimeEntryView>("ws.timer.add", {
      startedAt: "2026-12-14T07:00:00Z",
      minutes: 45,
      note: "reading",
    });
    expect(e).toMatchObject({
      durationMs: 45 * MIN,
      endedAt: "2026-12-14T07:45:00.000Z",
      running: false,
    });
    await expect(
      h.run("ws.timer.add", { startedAt: "2026-12-14T07:00:00Z", endedAt: "2026-12-14T06:00:00Z" }),
    ).rejects.toBeInstanceOf(WorkspaceError);
    await expect(h.run("ws.timer.add", { startedAt: "2026-12-14T07:00:00Z" })).rejects.toThrow();
    await h.run("ws.timer.delete", { id: e.id });
    expect((await h.run<{ total: number }>("ws.timer.list")).total).toBe(0);
    await expect(h.run("ws.timer.delete", { id: e.id })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("agent calls are proposals; current/list are reads", async () => {
    const h = await harness();
    const r = await h.registry.invoke("ws.timer.start", {}, h.ctx, { caller: "agent" });
    expect(r.status).toBe("proposed");
    const c = await h.registry.invoke("ws.timer.current", {}, h.ctx, { caller: "agent" });
    expect(c.status).toBe("done");
  });

  it("list filters by range (local days), project and task", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    // 13 грудня о 23:30 Київ → 14 грудня 00:30 Київ (через північ).
    await h.run("ws.timer.add", {
      projectId: p.id,
      startedAt: "2026-12-13T21:30:00Z",
      minutes: 60,
    });
    await h.run("ws.timer.add", { startedAt: "2026-12-10T10:00:00Z", minutes: 30 });
    const day14 = await h.run<{ entries: TimeEntryView[] }>("ws.timer.list", {
      from: "2026-12-14",
      to: "2026-12-14",
    });
    expect(day14.entries).toHaveLength(1);
    const day13 = await h.run<{ entries: TimeEntryView[] }>("ws.timer.list", {
      from: "2026-12-13",
      to: "2026-12-13",
    });
    expect(day13.entries).toHaveLength(1);
    const byP = await h.run<{ entries: TimeEntryView[]; totalMs: number }>("ws.timer.list", {
      projectId: p.id,
    });
    expect(byP.entries).toHaveLength(1);
    expect(byP.totalMs).toBe(60 * MIN);
  });
});

describe("ws.review.summary focus", () => {
  it("counts tracked minutes per project clipped to the period, keeps done counts", async () => {
    const h = await harness({ now: "2026-12-16T12:00:00Z" });
    const a = await h.run<Project>("ws.project.add", { name: "A" });
    const b = await h.run<Project>("ws.project.add", { name: "B" });
    const t = await h.run<TaskView>("ws.task.add", { title: "t", projectId: b.id });
    await h.run("ws.task.complete", { id: t.id });
    // Неділя 13 грудня 23:00 Київ (21:00Z) → понеділок 00:30 Київ: у тижні 14–20 лише 30 хв.
    await h.run("ws.timer.add", {
      projectId: a.id,
      startedAt: "2026-12-13T21:00:00Z",
      minutes: 90,
    });
    await h.run("ws.timer.add", {
      projectId: a.id,
      startedAt: "2026-12-15T08:00:00Z",
      minutes: 60,
    });
    await h.run("ws.timer.add", { startedAt: "2026-12-16T08:00:00Z", minutes: 15 }); // Вхідні
    const r = await h.run<ReviewSummary>("ws.review.summary", { period: "week" });
    expect(r.focus.map((f) => [f.name, f.minutes, f.done])).toEqual([
      ["A", 90, 0],
      [null, 15, 0],
      ["B", 0, 1],
    ]);
    expect(r.focusMinutes).toBe(105);
    const prev = await h.run<ReviewSummary>("ws.review.summary", {
      period: "week",
      date: "2026-12-10",
    });
    expect(prev.focus.find((f) => f.name === "A")?.minutes).toBe(60);
  });

  it("includes a running timer up to now and handles DST days", async () => {
    // 2026-03-29: Київ переходить на літній час (доба 23 год).
    const h = await harness({ now: "2026-03-29T12:00:00Z" });
    await h.run("ws.timer.add", {
      startedAt: "2026-03-28T21:30:00Z",
      endedAt: "2026-03-29T11:00:00Z",
    });
    const d = await h.run<ReviewSummary>("ws.review.summary", { period: "day" });
    // Місцева доба 29.03 починається о 22:00Z 28.03: у добі 11:00Z − 22:00Z... = 13 год - 0 → 780 хв.
    expect(d.focusMinutes).toBe(13 * 60);
    await h.run("ws.timer.start", { kind: "stopwatch" });
    h.advance(20 * MIN);
    const d2 = await h.run<ReviewSummary>("ws.review.summary", { period: "day" });
    expect(d2.focusMinutes).toBe(13 * 60 + 20);
  });
});
