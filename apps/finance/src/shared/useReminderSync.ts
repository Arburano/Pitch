import { deviceTimeZone, type FinanceSettings, type Subscription } from "@study/finance-module";
import { useEffect } from "react";
import { useI18n } from "../i18n";
import { useFinance } from "./data";
import { dayShort, money } from "./format";
import { reminderNotes } from "./reminders";

/**
 * Тримає розклад нагадувань у шторці Android у відповідності з базою: після старту й кожної
 * мутації (зміна, пауза, видалення, списання) — повна заміна розкладу (`reminders`).
 * Нагадування вимкнено в налаштуваннях (`remindersEnabled`) — розклад порожній.
 */
export function useReminderSync(): void {
  const { notify, version, invoke } = useFinance();
  const { t, locale } = useI18n();
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — тригер перечитування після мутацій
  useEffect(() => {
    if (!notify) return;
    let alive = true;
    (async () => {
      await notify.configure({
        hidePrivate: false,
        labels: {
          channelReminders: t("notify.channel"),
          privateReminder: t("notify.private"),
          done: t("notify.done"),
          snooze: t("notify.snooze"),
        },
      });
      const settings = await invoke<FinanceSettings>("finance.settings.get", {});
      const subs = settings.remindersEnabled
        ? await invoke<Subscription[]>("finance.sub.list", { active: true })
        : [];
      if (!alive) return;
      const notes = reminderNotes(subs, Date.now(), deviceTimeZone(), (s) => ({
        title: t("notify.title", { title: s.title }),
        text: t("notify.text", {
          amount: money(s.amountMinor, s.currency),
          date: dayShort(s.nextChargeOn, locale),
        }),
      }));
      await notify.reminders(notes);
    })().catch((e: unknown) => console.warn("finance: could not schedule reminders", e));
    return () => {
      alive = false;
    };
  }, [notify, version, invoke, t, locale]);
}
