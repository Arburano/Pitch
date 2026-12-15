import { reminderAt, type Subscription } from "@study/finance-module";
import type { FinanceNotify, ReminderNote } from "../platform/notify";

/**
 * Розклад нагадувань: одне на активну підписку — о 09:00 місцевого часу за
 * `remind_days_before` днів до `next_charge_on`. Минулі миті відкидаються (плагін теж їх
 * пропускає), підписки «без нагадування» (-1) — теж. Після списання дата зсувається — наступна
 * синхронізація дає нове нагадування.
 */
export function reminderNotes(
  subs: Subscription[],
  now: number,
  timeZone: string,
  text: (s: Subscription) => { title: string; text: string },
): ReminderNote[] {
  return subs
    .filter((s) => s.active)
    .flatMap((s) => {
      const at = reminderAt(s, timeZone);
      if (at === null) return [];
      const taskId = `sub:${s.id}`;
      return [{ id: `${taskId}:${at}`, taskId, at, ...text(s) }];
    })
    .filter((n) => n.at > now)
    .sort((a, b) => a.at - b.at);
}

/** Попросити дозвіл на сповіщення лише за дією користувача (збереження підписки). */
export async function ensureNotifyPermission(notify: FinanceNotify | null): Promise<void> {
  if (!notify) return;
  try {
    const s = await notify.status();
    if (s.permission === "prompt" || s.permission === "prompt-with-rationale") {
      await notify.requestPermission();
    }
  } catch (e) {
    console.warn("finance: could not ask for notification permission", e);
  }
}
