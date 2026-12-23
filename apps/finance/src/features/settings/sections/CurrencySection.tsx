import { type FinanceSettings, FX_SOURCES, type TxListResult } from "@study/finance-module";
import { Icon, Skeleton } from "@study/ui";
import { useId } from "react";
import { useI18n } from "../../../i18n";
import { errorMessage, useCommand, useFinance } from "../../../shared/data";
import { ACCOUNT_CURRENCIES, selectClass } from "../../../shared/form";
import { ErrorCard } from "../../../shared/ui";
import { Row, SettingsSection } from "../list";

/**
 * Базова валюта (лише поки немає операцій — рішення 11) і джерело курсів: НБУ / Yahoo / вручну.
 */
export function CurrencySection({ onNotice }: { onNotice(text: string): void }) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  const txs = useCommand<TxListResult>("finance.tx.list", { limit: 1 });
  if (settings.status === "error") {
    return (
      <div className="p-4">
        <ErrorCard title={t("state.error")} message={settings.message} onRetry={settings.retry} />
      </div>
    );
  }
  if (!settings.data || !txs.data) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  const s = settings.data;
  const locked = txs.data.count > 0;
  const set = async (key: string, value: unknown, done: string) => {
    try {
      await mutate("finance.settings.set", { key, value });
      onNotice(done);
    } catch (e) {
      console.error("finance: saving a setting failed", e);
      onNotice(t("tx.error", { message: errorMessage(e) }));
    }
  };
  const currencies = [...new Set([s.baseCurrency, ...ACCOUNT_CURRENCIES])];
  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title={t("settings.base")} description={t("settings.base.description")}>
        {locked ? (
          <Row
            icon="lock"
            title={t("settings.base.label")}
            subtitle={t("settings.base.locked", { count: txs.data.count })}
            value={s.baseCurrency}
          />
        ) : (
          <div className="flex items-center gap-4 px-4 py-3">
            <Icon name="currency_exchange" size={24} />
            <label htmlFor={`${ids}-base`} className="t-title-md min-w-0 flex-1">
              {t("settings.base.label")}
            </label>
            <select
              id={`${ids}-base`}
              value={s.baseCurrency}
              onChange={(e) => void set("baseCurrency", e.target.value, t("settings.saved"))}
              className={`${selectClass} max-w-32`}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}
      </SettingsSection>
      <SettingsSection title={t("settings.fx")} description={t("settings.fx.description")}>
        <fieldset>
          <legend className="sr-only">{t("settings.fx")}</legend>
          {FX_SOURCES.map((src) => {
            const on = s.fxSource === src;
            return (
              <label
                key={src}
                className="flex min-h-16 w-full cursor-pointer items-center gap-4 px-4 py-3 text-left transition-state hover:bg-surface has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
              >
                <input
                  type="radio"
                  name={`${ids}-fx`}
                  value={src}
                  checked={on}
                  onChange={() => void set("fxSource", src, t("settings.saved"))}
                  className="sr-only"
                />
                <Icon
                  name={on ? "radio_button_checked" : "radio_button_unchecked"}
                  size={24}
                  className={on ? "text-accent" : "text-on-surface-muted"}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-title-md">{t(`settings.fx.${src}`)}</span>
                  <span className="t-body-md text-on-surface-variant">
                    {t(`settings.fx.${src}.description`)}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      </SettingsSection>
    </div>
  );
}
