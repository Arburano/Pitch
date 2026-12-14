import type { TimeEntryView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { uk } from "../i18n/uk";
import {
  type ClockEntry,
  clockState,
  formatClock,
  formatDuration,
  formatMinutes,
  groupByDay,
  manualEntry,
  msUntilPlanned,
  parseMinutes,
  startInput,
} from "./timer";

const t: TFunction = (key, params) =>
  uk[key].replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? ""));

const T0 = Date.parse("2026-12-14T10:00:00Z");
const MIN = 60_000;
const entry = (p: Partial<ClockEntry>): ClockEntry => ({
  kind: "pomodoro",
  plannedMinutes: 25,
  startedAt: new Date(T0).toISOString(),
  endedAt: null,
  pausedMs: 0,
  pausedAt: null,
  ...p,
});

describe("clockState", () => {
  it("counts down a running pomodoro from started_at", () => {
    const s = clockState(entry({}), T0 + 10 * MIN);
    expect(s.elapsedMs).toBe(10 * MIN);
    expect(s.remainingMs).toBe(15 * MIN);
    expect(s.progress).toBeCloseTo(0.4);
    expect(s.overrun).toBe(false);
    expect(s.paused).toBe(false);
  });

  it("freezes while paused and subtracts finished pauses", () => {
    const e = entry({ pausedMs: 2 * MIN, pausedAt: new Date(T0 + 12 * MIN).toISOString() });
    const a = clockState(e, T0 + 13 * MIN);
    const b = clockState(e, T0 + 20 * MIN);
    expect(a.elapsedMs).toBe(10 * MIN);
    expect(b.elapsedMs).toBe(10 * MIN);
    expect(b.paused).toBe(true);
  });

  it("reports overrun past the planned time without stopping", () => {
    const s = clockState(entry({}), T0 + 28 * MIN + 12_000);
    expect(s.overrun).toBe(true);
    expect(s.overrunMs).toBe(3 * MIN + 12_000);
    expect(s.remainingMs).toBe(0);
    expect(s.progress).toBe(1);
  });

  it("stopwatch has no plan and cycles the ring each minute", () => {
    const s = clockState(entry({ kind: "stopwatch", plannedMinutes: null }), T0 + 90_000);
    expect(s.plannedMs).toBeNull();
    expect(s.remainingMs).toBeNull();
    expect(s.progress).toBeCloseTo(0.5);
  });
});

describe("msUntilPlanned", () => {
  it("is the remaining time for a running pomodoro only", () => {
    expect(msUntilPlanned(entry({}), T0 + 20 * MIN)).toBe(5 * MIN);
    expect(msUntilPlanned(entry({ pausedAt: new Date(T0).toISOString() }), T0)).toBeNull();
    expect(msUntilPlanned(entry({ kind: "stopwatch", plannedMinutes: null }), T0)).toBeNull();
    expect(msUntilPlanned(entry({}), T0 + 30 * MIN)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats the clock", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(25 * MIN + 3000)).toBe("25:03");
    expect(formatClock(62 * MIN + 3000)).toBe("1:02:03");
    expect(formatClock(-5)).toBe("00:00");
  });

  it("formats minutes as hours and minutes", () => {
    expect(formatMinutes(0, t)).toBe("0 хв");
    expect(formatMinutes(45, t)).toBe("45 хв");
    expect(formatMinutes(120, t)).toBe("2 год");
    expect(formatMinutes(135, t)).toBe("2 год 15 хв");
    expect(formatDuration(20_000, t)).toBe("< 1 хв");
    expect(formatDuration(50_000, t)).toBe("1 хв");
  });
});

describe("groupByDay", () => {
  const view = (id: string, startedAt: string, durationMs: number) =>
    ({ id, startedAt, durationMs }) as TimeEntryView;

  it("groups by local start date with totals, newest first", () => {
    const groups = groupByDay(
      [
        view("a", "2026-12-13T09:00:00Z", 25 * MIN),
        view("b", "2026-12-14T08:00:00Z", 50 * MIN),
        view("c", "2026-12-13T15:00:00Z", 10 * MIN),
        view("d", "2026-12-13T23:30:00Z", 5 * MIN),
      ],
      "Europe/Kyiv",
    );
    expect(groups.map((g) => g.date)).toEqual(["2026-12-14", "2026-12-13"]);
    // 23:30Z 13 груд — це вже 14 груд у Києві.
    expect(groups[0]?.entries.map((e) => e.id)).toEqual(["b", "d"]);
    expect(groups[0]?.totalMs).toBe(55 * MIN);
    expect(groups[1]?.entries.map((e) => e.id)).toEqual(["c", "a"]);
  });
});

describe("start input", () => {
  it("maps modes to ws.timer.start input", () => {
    expect(startInput("25", "")).toEqual({ kind: "pomodoro", minutes: 25 });
    expect(startInput("50", "")).toEqual({ kind: "pomodoro", minutes: 50 });
    expect(startInput("stopwatch", "")).toEqual({ kind: "stopwatch" });
    expect(startInput("custom", " 40 ")).toEqual({ kind: "pomodoro", minutes: 40 });
    expect(startInput("custom", "0")).toBeNull();
    expect(startInput("custom", "abc")).toBeNull();
    expect(parseMinutes("601")).toBeNull();
    expect(parseMinutes("600")).toBe(600);
  });
});

describe("manualEntry", () => {
  it("builds ws.timer.add input from local date and time", () => {
    expect(manualEntry("2026-12-14", "09:30", "45", "Europe/Kyiv")).toEqual({
      startedAt: "2026-12-14T07:30:00.000Z",
      minutes: 45,
    });
  });
  it("rejects bad fields", () => {
    expect(manualEntry("2026-02-30", "09:30", "45", "UTC")).toBeNull();
    expect(manualEntry("2026-12-14", "24:00", "45", "UTC")).toBeNull();
    expect(manualEntry("2026-12-14", "09:30", "0", "UTC")).toBeNull();
    expect(manualEntry("2026-12-14", "09:30", "1441", "UTC")).toBeNull();
  });
});
