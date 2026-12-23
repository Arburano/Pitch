import { describe, expect, it, vi } from "vitest";
import type { RestAlarmHost } from "./index";
import { createNotifyRestAlarm, parseLines, type TimerPayload, timerPayload } from "./notify";

const W = { id: "w1", title: "Верх A", startedAt: 1_000 };

describe("timerPayload", () => {
  it("shows a stopwatch for the workout and a countdown while resting", () => {
    const base = { workout: W, rest: null, hiddenWorkoutId: null };
    expect(timerPayload(base, 61_000)).toEqual({
      entryId: "workout:w1",
      title: "Верх A",
      plannedMs: null,
      elapsedMs: 60_000,
      at: 61_000,
      paused: false,
    });
    const resting = { ...base, rest: { workoutId: "w1", endAt: 151_000, title: "Верх A" } };
    expect(timerPayload(resting, 61_000)).toMatchObject({
      entryId: "rest:w1",
      plannedMs: 90_000,
      elapsedMs: 0,
    });
    // Відпочинок минув — знову секундомір.
    expect(timerPayload(resting, 151_000)?.entryId).toBe("workout:w1");
    expect(timerPayload({ ...base, hiddenWorkoutId: "w1" }, 61_000)).toBeNull();
    expect(timerPayload({ workout: null, rest: null, hiddenWorkoutId: null }, 0)).toBeNull();
  });
});

describe("parseLines", () => {
  it("keeps valid lines and skips broken ones", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      parseLines([
        '{"id":"a","kind":"timer.stop","payload":{"entryId":"rest:w1"},"at":5}',
        "{",
        "{}",
      ]),
    ).toEqual([{ id: "a", kind: "timer.stop", payload: { entryId: "rest:w1" }, at: 5 }]);
  });
});

function fakeFallback(): RestAlarmHost & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    schedule: (at) => log.push(`schedule ${at}`),
    cancel: () => log.push("cancel"),
    workout: () => log.push("workout"),
    onSkip: () => () => {},
    labels: () => {},
  };
}

function fakeCore(supported: boolean, lines: string[] = []) {
  const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
  return {
    calls,
    timers: () =>
      calls
        .filter((c) => c.cmd.endsWith("|timer"))
        .map((c) => c.args?.timer as TimerPayload | null),
    invoke: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      calls.push({ cmd, args });
      if (cmd.endsWith("|status"))
        return { supported, permission: "prompt", exactAlarms: true } as T;
      if (cmd.endsWith("|drain")) return { lines: lines.splice(0) } as T;
      return undefined as T;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createNotifyRestAlarm", () => {
  it("falls back to the in-window alarm on desktop", async () => {
    const fallback = fakeFallback();
    const host = await createNotifyRestAlarm(fakeCore(false), fallback);
    host.schedule(5, { sound: true, vibrate: true });
    expect(fallback.log).toEqual(["schedule 5"]);
  });

  it("drives the plugin timer: workout → rest → skip → finish", async () => {
    let now = 10_000;
    const core = fakeCore(true);
    const host = await createNotifyRestAlarm(core, fakeFallback(), { now: () => now });
    host.labels({ stop: "Стоп" });
    host.workout(W);
    await flush();
    // Дозвіл питаємо один раз, на першому тренуванні.
    expect(core.calls.map((c) => c.cmd.split("|")[1])).toEqual([
      "status",
      "configure",
      "request_permission",
      "timer",
    ]);
    expect(core.timers().at(-1)).toMatchObject({ entryId: "workout:w1", plannedMs: null });

    host.schedule(now + 90_000, { sound: true, vibrate: false });
    await flush();
    expect(core.timers().at(-1)).toMatchObject({ entryId: "rest:w1", plannedMs: 90_000 });

    now += 30_000;
    host.cancel();
    await flush();
    expect(core.timers().at(-1)).toMatchObject({ entryId: "workout:w1", elapsedMs: 39_000 });
    const n = core.timers().length;
    host.cancel();
    host.workout(W);
    await flush();
    expect(core.timers()).toHaveLength(n);

    // Без звуку й вібрації — без будильника, лише секундомір.
    host.schedule(now + 60_000, { sound: false, vibrate: false });
    await flush();
    expect(core.timers().at(-1)?.entryId).toBe("workout:w1");

    host.workout(null);
    await flush();
    expect(core.timers().at(-1)).toBeNull();
    expect(core.calls.filter((c) => c.cmd.endsWith("request_permission"))).toHaveLength(1);
  });

  it("applies shade actions: stop on rest skips it, stop on workout hides it, tap opens", async () => {
    const lines: string[] = [];
    const core = fakeCore(true, lines);
    const onOpen = vi.fn();
    const host = await createNotifyRestAlarm(core, fakeFallback(), { now: () => 0, onOpen });
    const skipped = vi.fn();
    const off = host.onSkip(skipped);
    host.workout(W);
    host.schedule(90_000, { sound: true, vibrate: true });
    lines.push(
      JSON.stringify({ id: "1", kind: "timer.stop", payload: { entryId: "rest:w1" }, at: 1 }),
      JSON.stringify({ id: "2", kind: "open", payload: { target: "timer" }, at: 2 }),
    );
    await host.drain();
    expect(skipped).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(core.calls.find((c) => c.cmd.endsWith("|ack"))?.args).toEqual({ ids: ["1", "2"] });
    expect(core.timers().at(-1)?.entryId).toBe("workout:w1");

    lines.push(
      JSON.stringify({ id: "3", kind: "timer.stop", payload: { entryId: "workout:w1" }, at: 3 }),
    );
    await host.drain();
    host.schedule(90_000, { sound: true, vibrate: true });
    host.cancel();
    await flush();
    expect(core.timers().at(-1)).toBeNull();
    off();
    lines.push(
      JSON.stringify({ id: "4", kind: "timer.stop", payload: { entryId: "rest:w1" }, at: 4 }),
    );
    await host.drain();
    expect(skipped).toHaveBeenCalledTimes(1);
  });
});
