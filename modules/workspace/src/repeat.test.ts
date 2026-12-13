import { describe, expect, it } from "vitest";
import { WorkspaceError } from "./errors";
import { anchoredRule, nextOccurrence, normalizeRepeat, parseRepeat } from "./repeat";

describe("parseRepeat", () => {
  it("accepts the supported subset and normalizes it", () => {
    expect(normalizeRepeat("FREQ=DAILY")).toBe("FREQ=DAILY");
    expect(normalizeRepeat("RRULE:freq=weekly;interval=2;byday=fr,mo")).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR",
    );
    expect(normalizeRepeat("FREQ=MONTHLY;INTERVAL=1")).toBe("FREQ=MONTHLY");
    expect(normalizeRepeat("FREQ=MONTHLY;BYMONTHDAY=31")).toBe("FREQ=MONTHLY;BYMONTHDAY=31");
    expect(normalizeRepeat("")).toBeNull();
    expect(normalizeRepeat(null)).toBeNull();
  });

  it.each([
    "FREQ=YEARLY",
    "FREQ=HOURLY",
    "FREQ=DAILY;COUNT=5",
    "FREQ=DAILY;UNTIL=20270101",
    "FREQ=DAILY;BYDAY=MO",
    "FREQ=WEEKLY;BYDAY=1MO",
    "FREQ=MONTHLY;BYDAY=MO",
    "FREQ=WEEKLY;INTERVAL=0",
    "FREQ=WEEKLY;INTERVAL=x",
    "FREQ=DAILY;FREQ=WEEKLY",
    "INTERVAL=2",
    "garbage",
  ])("rejects %s with a typed error", (rule) => {
    expect(() => parseRepeat(rule)).toThrow(WorkspaceError);
    try {
      parseRepeat(rule);
    } catch (e) {
      expect((e as WorkspaceError).code).toBe("unsupported_repeat");
    }
  });
});

describe("nextOccurrence", () => {
  it("daily and every N days", () => {
    expect(nextOccurrence("2026-12-13", "FREQ=DAILY", "2026-12-13")).toBe("2026-12-14");
    expect(nextOccurrence("2026-12-13", "FREQ=DAILY;INTERVAL=3", "2026-12-13")).toBe("2026-12-16");
    expect(nextOccurrence("2026-12-31", "FREQ=DAILY", "2026-12-31")).toBe("2027-01-01");
  });

  it("skips past occurrences of an overdue task", () => {
    expect(nextOccurrence("2026-12-10", "FREQ=DAILY", "2026-12-13")).toBe("2026-12-14");
    expect(nextOccurrence("2026-12-01", "FREQ=WEEKLY", "2026-12-13")).toBe("2026-12-15");
  });

  it("weekly with BYDAY and interval", () => {
    // 2026-12-14 — понеділок.
    expect(nextOccurrence("2026-12-14", "FREQ=WEEKLY", "2026-12-14")).toBe("2026-12-21");
    expect(nextOccurrence("2026-12-14", "FREQ=WEEKLY;BYDAY=MO,FR", "2026-12-14")).toBe(
      "2026-12-18",
    );
    expect(nextOccurrence("2026-12-18", "FREQ=WEEKLY;BYDAY=MO,FR", "2026-12-18")).toBe(
      "2026-12-21",
    );
    expect(nextOccurrence("2026-12-18", "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR", "2026-12-18")).toBe(
      "2026-12-28",
    );
    expect(nextOccurrence("2026-12-20", "FREQ=WEEKLY;BYDAY=SU", "2026-12-20")).toBe("2026-12-27");
  });

  it("monthly clamps to the month end", () => {
    expect(nextOccurrence("2027-01-31", "FREQ=MONTHLY", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence("2028-01-31", "FREQ=MONTHLY", "2028-01-31")).toBe("2028-02-29");
    expect(nextOccurrence("2026-12-15", "FREQ=MONTHLY;INTERVAL=2", "2026-12-15")).toBe(
      "2027-02-15",
    );
  });

  it("monthly with BYMONTHDAY takes the first such day strictly after the due date", () => {
    expect(nextOccurrence("2026-12-10", "FREQ=MONTHLY;BYMONTHDAY=15", "2026-12-10")).toBe(
      "2026-12-15",
    );
    expect(nextOccurrence("2026-12-20", "FREQ=MONTHLY;BYMONTHDAY=25", "2026-12-20")).toBe(
      "2026-12-25",
    );
    expect(nextOccurrence("2026-12-20", "FREQ=MONTHLY;BYMONTHDAY=15", "2026-12-20")).toBe(
      "2027-01-15",
    );
    expect(nextOccurrence("2026-12-15", "FREQ=MONTHLY;BYMONTHDAY=15", "2026-12-15")).toBe(
      "2027-01-15",
    );
    expect(
      nextOccurrence("2026-12-10", "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15", "2026-12-10"),
    ).toBe("2026-12-15");
    expect(
      nextOccurrence("2026-12-20", "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15", "2026-12-20"),
    ).toBe("2027-02-15");
    // Лютий без 30-го: 30 → 28.
    expect(nextOccurrence("2027-02-01", "FREQ=MONTHLY;BYMONTHDAY=30", "2027-02-01")).toBe(
      "2027-02-28",
    );
  });

  it("monthly keeps the anchor day after a short month", () => {
    const rule = anchoredRule("FREQ=MONTHLY", "2027-01-31");
    expect(rule).toBe("FREQ=MONTHLY;BYMONTHDAY=31");
    expect(nextOccurrence("2027-02-28", rule, "2027-02-28")).toBe("2027-03-31");
    expect(nextOccurrence("2027-03-31", rule, "2027-03-31")).toBe("2027-04-30");
    expect(anchoredRule("FREQ=MONTHLY", "2027-01-15")).toBe("FREQ=MONTHLY");
    expect(anchoredRule("FREQ=DAILY", "2027-01-31")).toBe("FREQ=DAILY");
  });
});
