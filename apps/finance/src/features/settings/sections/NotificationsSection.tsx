import { type FinanceSettings, NO_REMINDER } from "@study/finance-module";
import { Icon, Skeleton } from "@study/ui";
import { useId } from "react";
import { useI18n } from "../../../i18n";
import { errorMessage, useCommand, useFinance } from "../../../shared/data";
import { selectClass } from "../../../shared/form";
import { REMIND_OPTIONS } from "../../../shared/subForm";
import { ErrorCard } from "../../../shared/ui";
import { SettingsSection, SwitchRow } from "../list";
import { remindLabel } from "../text";

/**
 * Нагадування про підписки (увімк./вимк., типове «за N днів» для нових, «без нагадування») і
 * банер перевищення ліміту. Синхронізуються (`fin_setting`) — однаково на всіх пристроях.
 */
export function NotificationsSection({ onNotice }: { onNotice(text: string): void }) {
  const { t } = useI18n();
  const { mutate, notify } = useFinance();
  const ids = useId();
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  if (settings.status === "error") {
    return (
      <div className="p-4">
        <ErrorCard title={t("state.error")} message={settings.message} onRetry={settings.retry} />
      </div>
    );
  }
  if (!settings.data) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  const s = settings.data;
  const set = async (key: keyof FinanceSettings, value: unknown) => {
    try {
      await mutate("finance.settings.set", { key, value });
      onNotice(t("settings.saved"));
    } catch (e) {
      console.error("finance: saving a setting failed", e);
      onNotice(t("tx.error", { message: errorMessage(e) }));
    }
  };
  const options = [...new Set([...REMIND_OPTIONS, s.remindDaysDefault])].sort((a, b) => a - b);
  return (
    <div className="flex flex-col gap-4">
      <SettingsSection
        title={t("settings.reminders")}
        description={notify ? t("settings.reminders.android") : t("settings.reminders.banner")}
      >
        <SwitchRow
          icon="notifications"
          title={t("settings.reminders.enabled")}
          subtitle={t("settings.reminders.enabled.subtitle")}
          checked={s.remindersEnabled}
          onChange={(v) => void set("remindersEnabled", v)}
        />
        <div className="flex items-start gap-4 px-4 py-3">
          <Icon name="schedule" size={24} className="mt-0.5" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <label htmlFor={`${ids}-days`} className="flex flex-col">
              <span className="t-title-md">{t("settings.reminders.default")}</span>
              <span className="t-body-md text-on-surface-variant">
                {t("settings.reminders.default.subtitle")}
              </span>
            </label>
            <select
              id={`${ids}-days`}
              value={s.remindDaysDefault}
              disabled={!s.remindersEnabled}
              onChange={(e) => void set("remindDaysDefault", Number(e.target.value))}
              className={`${selectClass} max-w-64 disabled:opacity-40`}
            >
              {options.map((n) => (
                <option key={n} value={n}>
                  {remindLabel(t, n)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {s.remindDaysDefault === NO_REMINDER && (
          <p className="t-body-md px-4 text-on-surface-variant">{t("settings.reminders.none")}</p>
        )}
      </SettingsSection>
      <SettingsSection title={t("settings.budgetAlerts")}>
        <SwitchRow
          icon="warning"
          title={t("settings.budgetAlerts.enabled")}
          subtitle={t("settings.budgetAlerts.subtitle")}
          checked={s.budgetAlerts}
          onChange={(v) => void set("budgetAlerts", v)}
        />
      </SettingsSection>
    </div>
  );
}
