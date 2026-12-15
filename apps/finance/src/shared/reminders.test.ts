import type { Subscription } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { createFakeNotify } from "../platform/notify";
import { ensureNotifyPermission, reminderNotes } from "./reminders";

const base = {
  amountMinor: 4_900,
  currency: "UAH",
  period: "month",
  every: 1,
  remindDaysBefore: 1,
  active: true,
} as const;
const subs = [
  { ...base, id: "a", title: "A", nextChargeOn: "2026-12-20" },
  { ...base, id: "b", title: "B", nextChargeOn: "2026-12-16", remindDaysBefore: 0 },
  { ...base, id: "c", title: "C", nextChargeOn: "2026-12-18", active: false },
  // Нагадування вже минуло (14-го о 09:00).
  { ...base, id: "d", title: "D", nextChargeOn: "2026-12-15" },
  // Без нагадування.
  { ...base, id: "e", title: "E", nextChargeOn: "2026-12-25", remindDaysBefore: -1 },
] as unknown as Subscription[];

describe("reminderNotes", () => {
  it("schedules one reminder per active subscription at 09:00 local time", () => {
    const now = Date.parse("2026-12-15T08:00:00Z");
    const notes = reminderNotes(subs, now, "Europe/Kyiv", (s) => ({ title: s.title, text: "" }));
    expect(notes.map((n) => [n.taskId, new Date(n.at).toISOString()])).toEqual([
      ["sub:b", "2026-12-16T07:00:00.000Z"],
      ["sub:a", "2026-12-19T07:00:00.000Z"],
    ]);
    expect(notes[0]?.id).toBe(`sub:b:${notes[0]?.at}`);
  });
});

describe("ensureNotifyPermission", () => {
  it("asks only while the permission is undecided", async () => {
    const fake = createFakeNotify();
    await ensureNotifyPermission(fake);
    await ensureNotifyPermission(fake);
    expect(fake.calls.map((c) => c.method)).toEqual(["status", "requestPermission", "status"]);
    await ensureNotifyPermission(null);
  });
});
