import {
  AppShell,
  Button,
  EmptyState,
  IconButton,
  LayoutProvider,
  type NavLinkProps,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnalyticsScreen } from "../features/analytics/AnalyticsScreen";
import { BudgetAlert } from "../features/budget/BudgetAlert";
import { BudgetScreen } from "../features/budget/BudgetScreen";
import { OperationsScreen } from "../features/operations/OperationsScreen";
import { OverviewScreen } from "../features/overview/OverviewScreen";
import { SavingsScreen } from "../features/savings/SavingsScreen";
import { SettingsScreen } from "../features/settings/SettingsScreen";
import { SubsBanner } from "../features/subs/SubsBanner";
import { SubsScreen } from "../features/subs/SubsScreen";
import { TxSheet, type TxSheetTarget } from "../features/tx/TxSheet";
import { I18nProvider, useI18n } from "../i18n";
import { FinanceProvider, useFinance } from "../shared/data";
import { Fab, NoticeBar, type TxActions, TxActionsContext } from "../shared/ui";
import { useReminderSync } from "../shared/useReminderSync";
import { href, useRoute } from "./route";

function NavLink({ to, children, ...rest }: NavLinkProps) {
  return (
    <a href={to} {...rest}>
      {children}
    </a>
  );
}

function LanguageToggle() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Button
      variant="ghost"
      icon="translate"
      aria-label={`${t("lang.label")}: ${t("lang.switch")}`}
      onClick={() => setLocale(locale === "uk" ? "en" : "uk")}
    >
      {t("lang.switch")}
    </Button>
  );
}

/** Шестірня в шапці Огляду (телефон): Налаштування. На ширших екранах — пункт рейки. */
function SettingsLink() {
  const { t } = useI18n();
  return (
    <IconButton
      icon="settings"
      label={t("nav.settings")}
      onClick={() => {
        location.hash = href({ tab: "settings", section: null });
      }}
    />
  );
}

function Shell() {
  const { t } = useI18n();
  const { mock, readOnly } = useFinance();
  const route = useRoute();
  const layout = useLayoutClass();
  const [target, setTarget] = useState<TxSheetTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const actions = useMemo<TxActions>(
    () => ({
      add: (kind) => setTarget({ mode: "new", kind }),
      edit: (id) => setTarget({ mode: "edit", id }),
      notice: setNotice,
    }),
    [],
  );
  const close = useCallback(() => setTarget(null), []);
  // Шторка закривається з анімацією (vaul) — тост з'являється після неї.
  const showNotice = useCallback((text: string) => {
    setTimeout(() => setNotice(text), 350);
  }, []);
  const kind = route.tab === "operations" ? route.kind : "expense";
  // Інший розділ відкривається згори: інакше перехід з Аналітики лишав би стару прокрутку.
  // biome-ignore lint/correctness/useExhaustiveDependencies: тригер — зміна розділу
  useEffect(() => {
    // Без return: у нових Chromium scrollTo повертає Promise, і React прийняв би його за cleanup.
    window.scrollTo(0, 0);
  }, [route.tab]);
  useReminderSync();
  const subsItem = {
    id: "subs",
    to: href({ tab: "subs" }),
    label: t("nav.subs"),
    icon: "autorenew",
    active: route.tab === "subs",
  };

  const settingsItem = {
    id: "settings",
    to: href({ tab: "settings", section: null }),
    label: t("nav.settings"),
    icon: "settings",
    active: route.tab === "settings",
  };

  const savingsItem = {
    id: "savings",
    to: href({ tab: "savings" }),
    label: t("nav.savings"),
    icon: "trending_up",
    active: route.tab === "savings",
  };

  return (
    <TxActionsContext.Provider value={actions}>
      <AppShell
        brand={t("app.name")}
        brandBadge={mock ? "DEMO" : undefined}
        navLabel={t("nav.label")}
        LinkComponent={NavLink}
        items={[
          {
            id: "overview",
            to: href({ tab: "overview" }),
            label: t("nav.overview"),
            icon: "space_dashboard",
            active: route.tab === "overview",
          },
          {
            id: "operations",
            to: href({ tab: "operations", kind }),
            label: t("nav.operations"),
            icon: "receipt_long",
            active: route.tab === "operations",
          },
          {
            id: "analytics",
            to: href({
              tab: "analytics",
              view: route.tab === "analytics" ? route.view : "structure",
            }),
            label: t("nav.analytics"),
            icon: "donut_large",
            active: route.tab === "analytics",
          },
          {
            id: "budget",
            to: href({ tab: "budget", view: route.tab === "budget" ? route.view : "month" }),
            label: t("nav.budget"),
            icon: "savings",
            active: route.tab === "budget",
          },
          // Нижня панель телефону лишається з 4 пунктів: Підписки й Заощадження — з Огляду.
          // Налаштування на телефоні — шестірня в шапці Огляду.
          ...(layout === "compact" ? [] : [subsItem, savingsItem, settingsItem]),
        ]}
      >
        {mock && (
          <p className="t-label-sm border-b border-outline-variant px-4 py-1.5 pt-[calc(var(--s-2)+var(--safe-top))] text-center text-on-surface-muted normal-case">
            {t("mock.banner")}
          </p>
        )}
        {readOnly && (
          <p
            role="status"
            className="t-body-md bg-surface-high px-4 py-2 text-center text-on-surface"
          >
            {t("readonly.banner")}
          </p>
        )}
        {!readOnly && <SubsBanner />}
        {!readOnly && route.tab !== "settings" && <BudgetAlert />}
        {route.tab === "operations" ? (
          <OperationsScreen kind={route.kind} filter={route.filter} />
        ) : route.tab === "analytics" ? (
          <AnalyticsScreen view={route.view} filter={route.filter} />
        ) : route.tab === "budget" ? (
          <BudgetScreen view={route.view} />
        ) : route.tab === "subs" ? (
          <SubsScreen />
        ) : route.tab === "savings" ? (
          <SavingsScreen />
        ) : route.tab === "settings" ? (
          <SettingsScreen section={route.section} />
        ) : (
          <OverviewScreen
            languageAction={layout === "compact" ? <SettingsLink /> : <LanguageToggle />}
          />
        )}
      </AppShell>
      {route.tab === "operations" && layout === "compact" && (
        <Fab
          label={t(kind === "transfer" ? "overview.add.transfer" : "ops.add")}
          onClick={() => actions.add(kind)}
          raised={layout === "compact"}
        />
      )}
      <TxSheet target={target} onClose={close} onNotice={showNotice} />
      {/* Тост — лише коли шторка закрита, щоб не лягав на неї. */}
      <NoticeBar text={target ? null : notice} />
    </TxActionsContext.Provider>
  );
}

function Boot({ state }: { state: { status: "loading" } | { status: "error"; message: string } }) {
  const { t } = useI18n();
  if (state.status === "error") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center p-6">
        <EmptyState
          icon="error"
          title={t("state.error")}
          description={state.message}
          action={
            <Button variant="secondary" icon="refresh" onClick={() => location.reload()}>
              {t("common.retry")}
            </Button>
          }
        />
      </main>
    );
  }
  return (
    <main className="flex min-h-dvh flex-col gap-4 p-6" aria-busy aria-label={t("state.starting")}>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-64" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    </main>
  );
}

export function App() {
  return (
    <I18nProvider>
      <LayoutProvider>
        <FinanceProvider fallback={(state) => <Boot state={state} />}>
          <Shell />
        </FinanceProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
