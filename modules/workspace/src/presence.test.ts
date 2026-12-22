import { Registry } from "@study/commands";
import { openStore, pendingCount } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type Checkin,
  type CheckinRow,
  lastCheckin,
  type PlanBlock,
  type PresenceInput,
  type PresenceResult,
  presenceAt,
  type TaskView,
  type WorkspaceCtx,
  workspaceCommands,
} from "./index";

const iso = (time: string) => new Date(`2026-12-21T${time}:00+02:00`).toISOString();
const ms = (time: string) => Date.parse(iso(time));

describe("lastCheckin", () => {
  const row = (kind: CheckinRow["kind"], from: string, until: string, rev = from) =>
    ({ kind, text: null, startedAt: iso(from), until: iso(until), rev }) as CheckinRow;

  it("takes the newest state whatever the order; «clear» ends it earlier", () => {
    expect(lastCheckin([])).toBeNull();
    const rows = [row("dnd", "12:00", "13:00"), row("rest", "10:00", "10:30")];
    expect(lastCheckin(rows)).toMatchObject({ kind: "dnd", until: iso("13:00") });
    const cleared = [row("clear", "12:20", "12:20"), ...rows];
    expect(lastCheckin(cleared)).toMatchObject({ kind: "dnd", until: iso("12:20") });
    // «Завершити» після кінця нічого не подовжує.
    expect(lastCheckin([row("clear", "14:00", "14:00"), ...rows])?.until).toBe(iso("13:00"));
  });

  it("skips damaged rows; the same moment is decided by rev", () => {
    expect(lastCheckin([{ ...row("rest", "10:00", "10:30"), until: "soon" }])).toBeNull();
    expect(
      lastCheckin([row("rest", "10:00", "10:30", "2"), row("dnd", "10:00", "11:00", "1")])?.kind,
    ).toBe("rest");
  });
});

describe("presenceAt", () => {
  const block = (kind: PlanBlock["kind"], start: string, end: string) =>
    ({ id: kind, kind, startAt: iso(start), endAt: iso(end) }) as PlanBlock;
  const rest: Checkin = { kind: "rest", text: null, startedAt: iso("10:00"), until: iso("10:30") };
  const at = (time: string, over: Partial<PresenceInput> = {}) => {
    const { state, reason, until } = presenceAt({
      nowMs: ms(time),
      timerRunning: false,
      checkin: null,
      lastDoneAt: null,
      blocks: [block("work", "09:00", "13:00"), block("meal", "13:00", "13:45")],
      ...over,
    });
    return [state, reason, until];
  };

  it("the strongest signal wins", () => {
    expect(at("10:10", { timerRunning: true, checkin: rest })).toEqual(["busy", "timer", null]);
    expect(at("10:10", { checkin: rest })).toEqual(["busy", "rest", iso("10:30")]);
    expect(at("13:10", { lastDoneAt: ms("13:05") })).toEqual(["busy", "block", iso("13:45")]);
  });

  it("idle only when it is known: a task just done or a rest just over", () => {
    expect(at("11:05", { lastDoneAt: ms("11:00") })).toEqual(["idle", "just_done", iso("11:10")]);
    expect(at("11:10", { lastDoneAt: ms("11:00") })).toEqual(["unknown", "block", iso("13:00")]);
    expect(at("10:30", { checkin: rest })).toEqual(["idle", "rest_over", iso("11:30")]);
    expect(at("11:30", { checkin: rest })[0]).toBe("unknown");
    expect(at("10:30", { checkin: { ...rest, kind: "dnd" } })[0]).toBe("unknown");
    expect(at("20:00")).toEqual(["unknown", "none", null]);
  });
});

async function harness() {
  let now = ms("10:00");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: WorkspaceCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}, caller: "user" | "agent" = "user") => {
    const r = await registry.invoke(id, input, ctx, { caller });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const at = (time: string) => {
    now = ms(time);
  };
  return { store, ctx, registry, run, at };
}

describe("ws.checkin.*", () => {
  it("adds with a default length, replaces and ends; every change is synced", async () => {
    const h = await harness();
    const before = await pendingCount(h.store);
    expect(await h.run("ws.checkin.add", { kind: "rest" })).toMatchObject({ until: iso("10:30") });
    h.at("10:05");
    await h.run("ws.checkin.add", { kind: "working", text: " звіт ", minutes: 120 });
    h.at("10:20");
    expect(await h.run("ws.checkin.clear")).toEqual({
      kind: "working",
      text: "звіт",
      startedAt: iso("10:05"),
      until: iso("10:20"),
    });
    expect(await pendingCount(h.store)).toBe(before + 3);
    // Нічого завершувати — нічого не пишеться.
    h.at("10:25");
    await h.run("ws.checkin.clear");
    expect(await pendingCount(h.store)).toBe(before + 3);
  });

  it("starting a timer ends a rest, but not «do not disturb»", async () => {
    const h = await harness();
    await h.run("ws.checkin.add", { kind: "rest" });
    h.at("10:10");
    await h.run("ws.timer.start", {});
    const p = await h.run<PresenceResult>("ws.day.presence");
    expect(p).toMatchObject({ reason: "timer", checkin: { kind: "rest", until: iso("10:10") } });
    await h.run("ws.checkin.add", { kind: "dnd" });
    h.at("10:20");
    await h.run("ws.timer.start", {});
    expect((await h.run<PresenceResult>("ws.day.presence")).checkin?.until).toBe(iso("11:10"));
  });

  it("the agent sees the state but not the text, and cannot set it", async () => {
    const h = await harness();
    await h.run("ws.checkin.add", { kind: "working", text: "таємне" });
    const p = await h.run("ws.day.presence", {}, "agent");
    expect(p).toMatchObject({ state: "busy", reason: "working" });
    expect(JSON.stringify(p)).not.toContain("таємне");
    for (const [id, input] of [
      ["ws.checkin.add", { kind: "dnd" }],
      ["ws.checkin.clear", {}],
    ] as const) {
      const call = h.registry.invoke(id, input, h.ctx, { caller: "agent", confirmed: true });
      await expect(call).rejects.toThrow(/Only the owner/);
    }
  });
});

describe("ws.day.presence", () => {
  it("reads the day block, last night's sleep and a task just done; writes nothing", async () => {
    const h = await harness();
    const before = await pendingCount(h.store);
    expect(await h.run("ws.day.presence")).toMatchObject({ state: "unknown", checkin: null });
    expect(await pendingCount(h.store)).toBe(before);
    await h.run("ws.day.setup");
    expect(await h.run("ws.day.presence")).toMatchObject({
      state: "unknown",
      reason: "block",
      until: iso("13:00"),
      block: { kind: "work" },
    });
    const task = await h.run<TaskView>("ws.task.add", { title: "a" });
    await h.run("ws.task.complete", { id: task.id });
    expect(await h.run("ws.day.presence")).toMatchObject({ state: "idle", reason: "just_done" });
    h.at("03:00");
    expect(await h.run("ws.day.presence")).toMatchObject({
      state: "busy",
      block: { kind: "sleep", endAt: iso("08:00") },
    });
  });
});
