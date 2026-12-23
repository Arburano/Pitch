import { TIME_RE } from "@study/workspace-module";
import { useId, useRef, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, useWorkspace } from "../../shared/data";
import { notifyPrefs } from "../../shared/notifyPrefs";
import { Toggle } from "./NotifySection";

/** Поле часу змінюється по частинах (години, хвилини) — у базу йде те, на чому зупинились. */
const SAVE_MS = 500;

/**
 * Налаштування вечірнього плану: увімкнено (лише тут) й о котрій (спільне для пристроїв). Є й
 * на ПК — там Іскра пише в чат.
 */
export function EveningSection() {
  const { t } = useI18n();
  const id = useId();
  const prefs = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const saving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setTime = (eveningTime: string) => {
    notifyPrefs.set({ eveningTime });
    // Без скасування при закритті шторки: останній час однаково має зберегтись.
    clearTimeout(saving.current);
    saving.current = setTimeout(() => {
      mutate("ws.settings.set", { eveningTime }).catch((e: unknown) => {
        console.error("workspace: saving the evening time failed", e);
        agent.notice(t("settings.eveningTimeFailed", { message: errorMessage(e) }));
      });
    }, SAVE_MS);
  };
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
            <span className="flex min-w-0 flex-col">
              {t("settings.eveningTime")}
              <span className="t-meta font-normal text-on-surface-muted">
                {t("settings.eveningTimeNote")}
              </span>
            </span>
            <input
              id={id}
              type="time"
              disabled={readOnly}
              value={prefs.eveningTime}
              // Порожнє поле (час стерли) — лишити попередній.
              onChange={(e) => {
                if (TIME_RE.test(e.target.value)) setTime(e.target.value);
              }}
              className="t-label h-11 rounded-xl bg-surface-high px-3 tabular-nums outline-none focus:ring-accent"
            />
          </label>
        )}
      </div>
    </section>
  );
}
