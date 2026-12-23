import type {
  AccountWithBalance,
  Category,
  FinanceSettings,
  MarketCacheStatus,
} from "@study/finance-module";
import { Button, cn, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { go, href, type SettingsSection } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useCommand, useFinance } from "../../shared/data";
import { stampWhen } from "../../shared/savingsForm";
import { ErrorCard, NoticeBar } from "../../shared/ui";
import { useSyncState } from "../../shared/useSync";
import { Row, SettingsSection as Section } from "./list";
import { AccountsSection } from "./sections/AccountsSection";
import { CategoriesSection } from "./sections/CategoriesSection";
import { CurrencySection } from "./sections/CurrencySection";
import { ExportSection } from "./sections/ExportSection";
import { MarketSection } from "./sections/MarketSection";
import { NotificationsSection } from "./sections/NotificationsSection";
import { SyncSection } from "./sections/SyncSection";
import { remindLabel, syncWhen } from "./text";

const TITLES: Record<SettingsSection, MessageKey> = {
  currency: "settings.currency",
  accounts: "settings.accounts",
  categories: "settings.categories",
  notifications: "settings.notifications",
  sync: "settings.sync",
  market: "settings.market",
  export: "settings.export",
};

/**
 * Налаштування (docs/finance/SCREENS.md §11): compact / landscape — список і підекрани
 * (`#/settings/<розділ>`, «назад» до списку); expanded — два стовпці: розділи | деталі.
 */
export function SettingsScreen({ section }: { section: SettingsSection | null }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const expanded = layout === "expanded";
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  // Шторка закривається з анімацією — тост після неї.
  const onNotice = useCallback((text: string) => setTimeout(() => setNotice(text), 350), []);

  const detail = (s: SettingsSection) => {
    switch (s) {
      case "currency":
        return <CurrencySection onNotice={setNotice} />;
      case "accounts":
        return <AccountsSection onNotice={onNotice} />;
      case "categories":
        return <CategoriesSection onNotice={onNotice} />;
      case "notifications":
        return <NotificationsSection onNotice={setNotice} />;
      case "sync":
        return <SyncSection onNotice={setNotice} />;
      case "market":
        return <MarketSection onNotice={setNotice} />;
      case "export":
        return <ExportSection onNotice={setNotice} />;
    }
  };

  let body: ReactNode;
  let title = t("settings.title");
  let back: ReactNode;
  if (expanded) {
    const open = section ?? "currency";
    body = (
      <div className="grid min-h-full grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
        <div className="border-r border-outline-variant pb-8">
          <SettingsRoot active={open} />
        </div>
        <div className="min-w-0 pb-8">
          {/* Розділ уже видно активним рядком ліворуч; заголовок — для читачів екрана. */}
          <h2 className="sr-only">{t(TITLES[open])}</h2>
          <div className="max-w-2xl">{detail(open)}</div>
        </div>
      </div>
    );
  } else if (section) {
    title = t(TITLES[section]);
    back = (
      <IconButton
        icon="arrow_back"
        label={t("settings.back")}
        onClick={() => go({ tab: "settings", section: null })}
      />
    );
    body = (
      <div className={cn("pb-28", layout !== "compact" && "mx-auto w-full max-w-2xl")}>
        {detail(section)}
      </div>
    );
  } else {
    body = (
      <div className={cn("pb-28", layout !== "compact" && "mx-auto w-full max-w-2xl")}>
        <SettingsRoot active={null} />
      </div>
    );
  }

  return (
    <>
      <ScreenShell header={{ title, back, large: !section && !expanded }} primary={body} />
      <NoticeBar text={notice} />
    </>
  );
}

/** Корінь: Гроші · Сповіщення · Дані · Інтерфейс. */
function SettingsRoot({ active }: { active: SettingsSection | null }) {
  const { t, locale, setLocale } = useI18n();
  const { market: hasMarket } = useFinance();
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {});
  const cats = useCommand<Category[]>("finance.category.list", {});
  const cache = useCommand<MarketCacheStatus>("finance.market.cache.status", {});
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
        <Skeleton className="h-8 w-32" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  }
  const s = settings.data;
  const link = (section: SettingsSection) => ({
    href: href({ tab: "settings", section }),
    active: active === section,
  });
  const count = (n: number | undefined) => (n === undefined ? "…" : String(n));
  return (
    <div className="flex flex-col gap-4">
      <Section title={t("settings.money")} description={t("settings.money.description")}>
        <Row
          icon="currency_exchange"
          title={t("settings.currency")}
          subtitle={t(`settings.fx.${s.fxSource}.short`)}
          value={s.baseCurrency}
          {...link("currency")}
        />
        <Row
          icon="account_balance_wallet"
          title={t("settings.accounts")}
          subtitle={t("settings.accounts.subtitle")}
          value={count(accounts.data?.length)}
          {...link("accounts")}
        />
        <Row
          icon="sell"
          title={t("settings.categories")}
          subtitle={t("settings.categories.subtitle")}
          value={count(cats.data?.filter((c) => !c.parentId).length)}
          {...link("categories")}
        />
      </Section>
      <Section title={t("settings.alerts")}>
        <Row
          icon="notifications"
          title={t("settings.notifications")}
          subtitle={t("settings.notifications.subtitle")}
          value={s.remindersEnabled ? remindLabel(t, s.remindDaysDefault) : t("settings.off")}
          {...link("notifications")}
        />
      </Section>
      <Section title={t("settings.data")} description={t("settings.data.description")}>
        <SyncRow active={active === "sync"} />
        <Row
          icon="language"
          title={t("settings.market")}
          subtitle={
            hasMarket
              ? cache.data?.lastFetchedAt
                ? t("settings.market.last", { when: stampWhen(cache.data.lastFetchedAt, locale) })
                : t("settings.market.subtitle")
              : t("settings.market.unavailable")
          }
          {...link("market")}
        />
        <Row
          icon="download"
          title={t("settings.export")}
          subtitle={t("settings.export.subtitle")}
          {...link("export")}
        />
      </Section>
      <Section title={t("settings.interface")}>
        <Row
          icon="translate"
          title={t("lang.label")}
          value={locale === "uk" ? "Українська" : "English"}
          onClick={() => setLocale(locale === "uk" ? "en" : "uk")}
          chevron={false}
        />
      </Section>
    </div>
  );
}

/** «Синхронізація · Остання: …» або «Остання: помилка · Повторити» (кнопка поруч, не всередині). */
function SyncRow({ active }: { active: boolean }) {
  const { t, locale } = useI18n();
  const { sync } = useFinance();
  const state = useSyncState();
  const configured = Boolean(state.url && state.hasKey);
  const subtitle = !configured
    ? t("sync.notConfigured")
    : state.syncing
      ? t("sync.running")
      : state.error
        ? t("sync.lastError")
        : t("sync.last", { when: syncWhen(t, locale, state.lastSyncAt) });
  return (
    <div className={cn("flex items-center", active && "bg-surface-high")}>
      <div className="min-w-0 flex-1">
        <Row
          icon="sync"
          title={t("settings.sync")}
          subtitle={subtitle}
          danger={configured && !state.syncing && state.error !== null}
          href={href({ tab: "settings", section: "sync" })}
          chevron={!(configured && state.error)}
        />
      </div>
      {configured && state.error && !state.syncing && (
        <Button
          variant="outline"
          icon="refresh"
          className="mr-4"
          onClick={() => void sync.syncNow()}
        >
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}
