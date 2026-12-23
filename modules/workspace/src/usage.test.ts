import { describe, expect, it } from "vitest";
import {
  type AppSession,
  appTotals,
  categoryOf,
  countSwitches,
  dayRange,
  defaultCategory,
  normalizeSessions,
  sessionsIn,
  spanMs,
  unionSpans,
  usageState,
} from "./usage";

const S = 1000;
const s = (pkg: string, from: number, to: number, label = pkg): AppSession => ({
  pkg,
  label,
  startMs: from * S,
  endMs: to * S,
});
const show = (xs: AppSession[]) => xs.map((x) => `${x.pkg} ${x.startMs / S}-${x.endMs / S}`);
const HOUR = 3_600_000;

describe("normalizeSessions", () => {
  it("sorts, drops broken ones and trampolines", () => {
    expect(
      show(
        normalizeSessions([
          s("b", 50, 90),
          s("a", 10, 40),
          s("x", 20, 20),
          s("x", 30, 5),
          { pkg: "n", label: "n", startMs: Number.NaN, endMs: 5 },
          s("t", 45, 45.5),
        ]),
      ),
    ).toEqual(["a 10-40", "b 50-90"]);
  });

  it("merges gaps under 5 s, not 5 s, and not across another app", () => {
    expect(show(normalizeSessions([s("a", 10, 30), s("a", 34, 60)]))).toEqual(["a 10-60"]);
    expect(show(normalizeSessions([s("a", 10, 30), s("a", 35, 60)]))).toHaveLength(2);
    expect(show(normalizeSessions([s("a", 10, 30), s("b", 30, 32), s("a", 32, 60)]))).toEqual([
      "a 10-30",
      "b 30-32",
      "a 32-60",
    ]);
    // Миттєвий перехід (< 1 с) сеанс не розриває.
    expect(show(normalizeSessions([s("a", 10, 30), s("b", 30, 30.4), s("a", 30.5, 60)]))).toEqual([
      "a 10-60",
    ]);
  });

  it("never counts a minute twice: the later app wins, the rest of the longer one stays", () => {
    const xs = [s("a", 0, 100), s("b", 20, 40), s("a", 60, 120), s("c", 90, 95)];
    const out = normalizeSessions(xs);
    expect(show(out)).toEqual(["a 0-20", "b 20-40", "a 40-90", "c 90-95", "a 95-120"]);
    expect(out.reduce((a, x) => a + spanMs(x), 0)).toBe(120 * S);
  });

  it("does not change its input and is idempotent", () => {
    const xs = [s("a", 0, 100), s("b", 20, 40), s("b", 42, 50)];
    const copy = structuredClone(xs);
    const once = normalizeSessions(xs);
    expect(xs).toEqual(copy);
    expect(normalizeSessions(once)).toEqual(once);
  });
});

describe("local day", () => {
  it("is 23 / 25 hours long on DST days", () => {
    const len = (d: string) => spanMs(dayRange(d, "Europe/Kyiv")) / HOUR;
    expect([len("2026-12-21"), len("2026-03-29"), len("2026-10-25")]).toEqual([24, 23, 25]);
  });

  it("clips a session over midnight to each day", () => {
    const range = dayRange("2026-12-21", "Europe/Kyiv");
    const next = dayRange("2026-12-22", "Europe/Kyiv");
    const night = { pkg: "a", label: "A", startMs: range.endMs - HOUR, endMs: range.endMs + HOUR };
    expect(sessionsIn([night], range)).toEqual([{ ...night, endMs: range.endMs }]);
    expect(sessionsIn([night], next)).toEqual([{ ...night, startMs: next.startMs }]);
    expect(sessionsIn([night], dayRange("2026-12-23", "Europe/Kyiv"))).toEqual([]);
  });
});

describe("categories", () => {
  it("has defaults, unknown apps are neutral, the owner's choice wins", () => {
    expect(defaultCategory("com.google.android.youtube")).toBe("distracting");
    expect(defaultCategory("com.supercell.clashofclans")).toBe("distracting");
    expect(defaultCategory("app.lifeos.workspace")).toBe("work");
    expect(defaultCategory("org.telegram.messenger")).toBe("neutral");
    expect(defaultCategory("constructor")).toBe("neutral");
    expect(categoryOf("com.google.android.youtube", { "com.google.android.youtube": "work" })).toBe(
      "work",
    );
    expect(categoryOf("toString", {})).toBe("neutral");
  });
});

describe("totals", () => {
  it("sums per app with the latest label", () => {
    const xs = [s("a", 0, 90, "Old"), s("b", 100, 400), s("a", 500, 530, "New")];
    expect(appTotals(xs, { b: "distracting" })).toEqual([
      {
        pkg: "b",
        label: "b",
        category: "distracting",
        ms: 300 * S,
        minutes: 5,
        sessions: 1,
      },
      { pkg: "a", label: "New", category: "neutral", ms: 120 * S, minutes: 2, sessions: 2 },
    ]);
  });

  it("counts switches between different apps, not returns after a break", () => {
    expect(countSwitches([])).toBe(0);
    expect(
      countSwitches([
        s("a", 0, 10),
        s("b", 10, 20),
        s("b", 40, 50),
        s("a", 110, 120),
        s("b", 181, 190),
      ]),
    ).toBe(2);
  });
});

describe("coverage", () => {
  const range = { startMs: 0, endMs: 24 * HOUR };
  it("tells «not collected» from «not used»", () => {
    const now = 48 * HOUR;
    expect(usageState([], range, now, false)).toBe("none");
    expect(usageState([], range, now, true)).toBe("partial");
    expect(usageState([{ startMs: -HOUR, endMs: 30 * HOUR }], range, now, false)).toBe("full");
    expect(usageState([{ startMs: 12 * HOUR, endMs: 30 * HOUR }], range, now, true)).toBe(
      "partial",
    );
  });

  it("needs only the elapsed part of today; the future is unknown", () => {
    const covered = [{ startMs: -HOUR, endMs: 10 * HOUR }];
    expect(usageState(covered, range, 10 * HOUR + 60_000, true)).toBe("full");
    expect(usageState(covered, range, 12 * HOUR, true)).toBe("partial");
    expect(usageState(covered, range, -2 * HOUR, false)).toBe("none");
  });

  it("unionSpans joins touching spans", () => {
    expect(
      unionSpans([
        { startMs: 5, endMs: 9 },
        { startMs: 1, endMs: 5 },
        { startMs: 20, endMs: 10 },
        { startMs: 11, endMs: 12 },
      ]),
    ).toEqual([
      { startMs: 1, endMs: 9 },
      { startMs: 11, endMs: 12 },
    ]);
  });
});
