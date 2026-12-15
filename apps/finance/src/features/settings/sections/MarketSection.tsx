import type { FinanceSettings, MarketCacheStatus } from "@study/finance-module";
import { Button, Skeleton } from "@study/ui";
import { useState } from "react";
import { href } from "../../../app/route";
import { useI18n } from "../../../i18n";
import { errorMessage, useCommand, useFinance } from "../../../shared/data";
import { stampWhen } from "../../../shared/savingsForm";
import { ErrorCard } from "../../../shared/ui";
import { Row, SettingsSection } from "../list";

/** Ринкові дані: провайдери, останнє оновлення, розмір кешу, «Очистити кеш». */
export function MarketSection({ onNotice }: { onNotice(text: string): void }) {
  const { t, locale } = useI18n();
  const { mutate, market } = useFinance();
  const [busy, setBusy] = useState(false);
  const cache = useCommand<MarketCacheStatus>("finance.market.cache.status", {});
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  if (cache.status === "error") {
    return (
      <div className="p-4">
        <ErrorCard title={t("state.error")} message={cache.message} onRetry={cache.retry} />
      </div>
    );
  }
  if (!cache.data || !settings.data) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  const c = cache.data;
  const fx = settings.data.fxSource;
  const clear = async () => {
    setBusy(true);
    try {
      const r = await mutate<{ removed: number }>("finance.market.cache.clear", {});
      onNotice(t("settings.market.cleared", { count: r.removed }));
    } catch (e) {
      console.error("finance: clearing the market cache failed", e);
      onNotice(t("tx.error", { message: errorMessage(e) }));
    } finally {
      setBusy(false);
    }
  };
  const status = market ? t("settings.market.on") : t("settings.market.unavailable");
  const n = (source: string) => c.sources[source] ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title={t("settings.market.providers")} description={status}>
        <Row
          icon="currency_exchange"
          title={t("settings.fx")}
          subtitle={t(`settings.fx.${fx}.short`)}
          href={href({ tab: "settings", section: "currency" })}
        />
        <Row
          icon="account_balance"
          title={t("settings.market.nbu.title")}
          subtitle={t("settings.market.nbu")}
          value={String(n("nbu"))}
        />
        <Row
          icon="monitoring"
          title="Yahoo Finance"
          subtitle={t("settings.market.yahoo")}
          value={String(n("yahoo"))}
        />
        <Row
          icon="currency_bitcoin"
          title="CoinGecko"
          subtitle={t("settings.market.coingecko")}
          value={String(n("coingecko"))}
        />
      </SettingsSection>
      <SettingsSection
        title={t("settings.market.cache")}
        description={t("settings.market.cache.description")}
      >
        <Row
          icon="history"
          title={t("settings.market.lastRefresh")}
          value={c.lastFetchedAt ? stampWhen(c.lastFetchedAt, locale) : t("settings.market.never")}
        />
        <Row icon="database" title={t("settings.market.entries")} value={String(c.entries)} />
        <div className="px-4 py-2">
          <Button
            variant="secondary"
            icon="delete_sweep"
            onClick={() => void clear()}
            disabled={busy || c.entries === 0}
          >
            {t("settings.market.clear")}
          </Button>
        </div>
      </SettingsSection>
    </div>
  );
}
