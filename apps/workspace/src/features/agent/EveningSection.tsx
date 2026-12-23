import { TIME_RE } from "@study/workspace-module";
import { useId, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { notifyPrefs } from "../../shared/notifyPrefs";
import { Toggle } from "./NotifySection";

/** Налаштування вечірнього плану: увімкнено й о котрій. Є й на ПК — там Іскра пише в чат. */
export function EveningSection() {
  const { t } = useI18n();
  const id = useId();
  const prefs = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface">{t("settings.evening")}</h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <Toggle
          checked={prefs.evening}
          onChange={(evening) => notifyPrefs.set({ evening })}
          note={t("settings.eveningNote")}
        >
          {t("settings.eveningOn")}
        </Toggle>
        {prefs.evening && (
          <label htmlFor={id} className="t-body flex min-h-11 items-center justify-between gap-3">
            {t("settings.eveningTime")}
            <input
              id={id}
              type="time"
              value={prefs.eveningTime}
              // Порожнє поле (час стерли) — лишити попередній.
              onChange={(e) => {
                if (TIME_RE.test(e.target.value)) notifyPrefs.set({ eveningTime: e.target.value });
              }}
              className="t-label h-11 rounded-xl bg-surface-high px-3 tabular-nums outline-none focus:ring-accent"
            />
          </label>
        )}
      </div>
    </section>
  );
}
