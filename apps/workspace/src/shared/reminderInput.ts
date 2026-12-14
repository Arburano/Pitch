import { MAX_REMINDER_MINUTES } from "@study/workspace-module";

export const REMINDER_UNITS = { min: 1, hour: 60, day: 1440 } as const;
export type ReminderUnit = keyof typeof REMINDER_UNITS;

export type CustomReminder =
  | { ok: true; minutes: number }
  | { ok: false; error: "notPositiveInteger" | "tooLarge" };

/**
 * «Своє» нагадування: додатне ціле число одиниць (хв / год / дн), разом не більше
 * MAX_REMINDER_MINUTES (30 днів). Нічого не обрізається — помилка показується користувачу.
 */
export function customReminder(amount: string, unit: ReminderUnit): CustomReminder {
  const raw = amount.trim();
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) return { ok: false, error: "notPositiveInteger" };
  const minutes = Number(raw) * REMINDER_UNITS[unit];
  if (minutes > MAX_REMINDER_MINUTES) return { ok: false, error: "tooLarge" };
  return { ok: true, minutes };
}
