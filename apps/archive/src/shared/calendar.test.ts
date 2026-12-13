import { describe, expect, it } from "vitest";
import fixtures from "../../../../docs/port/fixtures/ui-calendar.json";
import {
  activityBars,
  type CalendarGrid,
  calendarGrid,
  canGoBack,
  canGoForward,
  edgeEnabledDay,
  initialMonth,
  monthBounds,
  monthOf,
  nextEnabledDay,
} from "./calendar";

interface Fixtures {
  groups: {
    calendarGrid: {
      name: string;
      input: {
        year: number;
        month: number;
        firstWeekday: number;
        countsByDay: Record<string, number>;
      };
      expected: CalendarGrid;
    }[];
    monthNavigation: {
      name: string;
      input: { countsKeys: string[]; today: string; selected: string | null; viewMonth: string };
      expected: { initialMonth: string; canGoBack: boolean; canGoForward: boolean };
    }[];
    activityBars: {
      name: string;
      input: { today: string; tz: string; days: number; createdAt: string[] };
      expected: Record<string, unknown>;
    }[];
  };
}

const fx = fixtures as unknown as Fixtures;

describe("ui-calendar fixtures", () => {
  for (const c of fx.groups.calendarGrid) {
    it(`grid: ${c.name}`, () => {
      const { year, month, firstWeekday, countsByDay } = c.input;
      expect(calendarGrid(year, month, firstWeekday, countsByDay)).toEqual(c.expected);
    });
  }
  for (const c of fx.groups.monthNavigation) {
    it(`navigation: ${c.name}`, () => {
      const { countsKeys, today, selected, viewMonth } = c.input;
      const { first, last } = monthBounds(countsKeys, today);
      expect(monthOf(today)).toBe(last);
      expect(initialMonth(today, selected)).toBe(c.expected.initialMonth);
      expect(canGoBack(viewMonth, first)).toBe(c.expected.canGoBack);
      expect(canGoForward(viewMonth, last)).toBe(c.expected.canGoForward);
    });
  }
  for (const c of fx.groups.activityBars) {
    it(`bars: ${c.name}`, () => {
      const { today, tz, days, createdAt } = c.input;
      const got = activityBars(today, days, createdAt, tz);
      expect(got).toMatchObject(c.expected);
    });
  }
});

describe("keyboard navigation", () => {
  const counts = { "2026-11-30": 1, "2026-12-03": 2, "2026-12-10": 1 };
  it("skips days without records and crosses months", () => {
    expect(nextEnabledDay(counts, "2026-12-03", 1, "2026-11", "2026-12")).toBe("2026-12-10");
    expect(nextEnabledDay(counts, "2026-12-03", -1, "2026-11", "2026-12")).toBe("2026-11-30");
    expect(nextEnabledDay(counts, "2026-12-03", 7, "2026-11", "2026-12")).toBe("2026-12-10");
    expect(nextEnabledDay(counts, "2026-12-10", 1, "2026-11", "2026-12")).toBeNull();
    expect(nextEnabledDay(counts, "2026-11-30", -1, "2026-11", "2026-12")).toBeNull();
  });
  it("home and end", () => {
    expect(edgeEnabledDay(counts, "2026-12", false)).toBe("2026-12-03");
    expect(edgeEnabledDay(counts, "2026-12", true)).toBe("2026-12-10");
    expect(edgeEnabledDay(counts, "2026-10", true)).toBeNull();
  });
});
