import { MAX_REMINDER_MINUTES } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { customReminder } from "./reminderInput";

describe("customReminder", () => {
  it("accepts positive integers and converts units to minutes", () => {
    expect(customReminder("15", "min")).toEqual({ ok: true, minutes: 15 });
    expect(customReminder(" 2 ", "hour")).toEqual({ ok: true, minutes: 120 });
    expect(customReminder("30", "day")).toEqual({ ok: true, minutes: MAX_REMINDER_MINUTES });
  });

  it("rejects zero, fractions, negatives, empty and text", () => {
    for (const v of ["0", "1.5", "-3", "", "abc", "1e3"]) {
      expect(customReminder(v, "min")).toEqual({ ok: false, error: "notPositiveInteger" });
    }
  });

  it("rejects values above 30 days instead of clamping", () => {
    expect(customReminder("31", "day")).toEqual({ ok: false, error: "tooLarge" });
    expect(customReminder("99999", "day")).toEqual({ ok: false, error: "tooLarge" });
    expect(customReminder("43201", "min")).toEqual({ ok: false, error: "tooLarge" });
  });
});
