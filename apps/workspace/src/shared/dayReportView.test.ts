import { buildDayReport, type DayReportInput, zonedToUtc } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { appSessions, isEmptyDay, reportRows, sessionsIn } from "./dayReportView";

const TZ = "Europe/Kyiv";
const at = (date: string, time: string) => zonedToUtc(date, time, TZ);

function report(date: string, patch: Partial<DayReportInput> = {}, now?: number) {
  return buildDayReport({
    date,
    timeZone: TZ,
    nowMs: now ?? at("2026-12-31", "12:00"),
    entries: [],
    tasks: [],
    planItems: [],
    blocks: [],
    usage: { state: "none", sessions: [] },
    ...patch,
  });
}
const app = (pkg: string, startMs: number, minutes: number) => ({
  pkg,
  label: pkg,
  startMs,
  endMs: startMs + minutes * 60_000,
});

describe("reportRows", () => {
  const D = "2026-12-20";

  it("splits a session over two hours and folds empty hours into one gap", () => {
    const r = report(D, {
      usage: {
        state: "full",
        sessions: [app("a", at(D, "09:50"), 25), app("a", at(D, "10:40"), 5)],
      },
    });
    const rows = reportRows(r, at(D, "23:59") + 86_400_000);
    expect(rows.map((x) => x.kind)).toEqual(["gap", "hour", "hour", "gap"]);
    const [, nine, ten] = rows;
    if (nine?.kind !== "hour" || ten?.kind !== "hour") throw new Error("hours expected");
    expect(nine.apps[0]?.spans).toEqual([{ startMs: at(D, "09:50"), endMs: at(D, "10:00") }]);
    expect(ten.apps[0]).toMatchObject({ ms: 20 * 60_000 });
    expect(ten.apps[0]?.spans).toHaveLength(2);
    expect(ten.appSegments[0]).toMatchObject({ from: 0, to: 0.25 });
    expect(appSessions(r, "a")).toHaveLength(2);
    expect(sessionsIn(r, ten)).toHaveLength(2);
  });

  it("today: the gap ends now and later hours appear only with a plan", () => {
    const now = at(D, "12:30");
    const task = {
      id: "t",
      title: "T",
      projectId: null,
      status: "todo" as const,
      dueLocalDate: null,
      planDate: D,
      planTime: "18:15",
      estimateMin: 30,
      completedAt: null,
    };
    const rows = reportRows(report(D, { tasks: [task] }, now), now);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kind: "gap", endMs: now });
    expect(rows[1]).toMatchObject({ kind: "hour", hour: "18:00", plan: [{ status: "upcoming" }] });
  });

  it("marks the second 03:00 of the autumn clock change", () => {
    const dst = "2026-10-25";
    const first = at(dst, "02:00") + 3_600_000;
    const r = report(dst, {
      usage: { state: "full", sessions: [app("a", first, 10), app("b", first + 3_600_000, 10)] },
    });
    const hours = reportRows(r, at("2026-10-27", "00:00")).filter((x) => x.kind === "hour");
    expect(hours.map((h) => [h.hour, h.repeat])).toEqual([
      ["03:00", false],
      ["03:00", true],
    ]);
    expect(new Set(hours.map((h) => h.key)).size).toBe(2);
  });

  it("knows an empty day", () => {
    expect(isEmptyDay(report(D))).toBe(true);
  });
});
