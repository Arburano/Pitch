import { describe, expect, it } from "vitest";
import { WorkspaceError } from "./errors";
import {
  nextReminders,
  normalizeReminders,
  parseReminders,
  type ReminderSource,
} from "./reminders";

describe("normalizeReminders", () => {
  it("dedupes and sorts", () => {
    expect(normalizeReminders([60, 0, 30, 60, 1440, 10])).toEqual([0, 10, 30, 60, 1440]);
    expect(normalizeReminders([])).toEqual([]);
    expect(normalizeReminders([45])).toEqual([45]);
  });

  it.each([[-1], [1.5], [Number.NaN], [30 * 24 * 60 + 1]])("rejects %d", (m) => {
    expect(() => normalizeReminders([m])).toThrow(WorkspaceError);
  });

  it("parses stored JSON defensively", () => {
    expect(parseReminders("[30,0,30]")).toEqual([0, 30]);
    expect(parseReminders("{bad")).toEqual([]);
    expect(parseReminders('{"a":1}')).toEqual([]);
  });
});

const task = (over: Partial<ReminderSource>): ReminderSource => ({
  id: "t1",
  status: "todo",
  dueLocalDate: "2026-12-14",
  dueLocalTime: "20:00",
  timeZone: "Europe/Kyiv",
  reminders: [0, 30],
  ...over,
});

describe("nextReminders", () => {
  it("returns reminders inside [from, to) sorted by time", () => {
    const r = nextReminders(
      [task({}), task({ id: "t2", dueLocalTime: "19:00", reminders: [60] })],
      "2026-12-14T00:00:00Z",
      "2026-12-15T00:00:00Z",
    );
    expect(r).toEqual([
      { taskId: "t2", at: "2026-12-14T16:00:00.000Z", offsetMinutes: 60 },
      { taskId: "t1", at: "2026-12-14T17:30:00.000Z", offsetMinutes: 30 },
      { taskId: "t1", at: "2026-12-14T18:00:00.000Z", offsetMinutes: 0 },
    ]);
    // Кінець вікна не включно.
    expect(
      nextReminders([task({})], "2026-12-14T00:00:00Z", Date.parse("2026-12-14T18:00:00Z")),
    ).toHaveLength(1);
  });

  it("all-day tasks remind relative to 09:00 local", () => {
    const r = nextReminders(
      [task({ dueLocalTime: null, reminders: [0, 1440] })],
      new Date("2026-12-12T00:00:00Z"),
      new Date("2026-12-15T00:00:00Z"),
    );
    expect(r.map((x) => x.at)).toEqual(["2026-12-13T07:00:00.000Z", "2026-12-14T07:00:00.000Z"]);
  });

  it("skips done, cancelled, deleted and undated tasks; reads raw JSON rows", () => {
    const from = "2026-12-01T00:00:00Z";
    const to = "2027-01-01T00:00:00Z";
    expect(
      nextReminders(
        [
          task({ status: "done" }),
          task({ status: "cancelled" }),
          task({ isDeleted: true }),
          task({ dueLocalDate: null }),
        ],
        from,
        to,
      ),
    ).toEqual([]);
    const raw = task({ reminders: undefined, remindersJson: "[10]", status: "doing" });
    expect(nextReminders([raw], from, to).map((x) => x.offsetMinutes)).toEqual([10]);
  });

  it("follows DST: the same wall time maps to different UTC", () => {
    const before = nextReminders(
      [task({ dueLocalDate: "2027-03-27", dueLocalTime: "09:00", reminders: [0] })],
      "2027-03-01T00:00:00Z",
      "2027-04-01T00:00:00Z",
    );
    const after = nextReminders(
      [task({ dueLocalDate: "2027-03-29", dueLocalTime: "09:00", reminders: [0] })],
      "2027-03-01T00:00:00Z",
      "2027-04-01T00:00:00Z",
    );
    expect(before[0]?.at).toBe("2027-03-27T07:00:00.000Z");
    expect(after[0]?.at).toBe("2027-03-29T06:00:00.000Z");
  });
});
