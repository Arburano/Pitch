import type { TodayResult } from "@study/sport-module";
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
import { AnalyticsScreen } from "../features/analytics/AnalyticsScreen";
import { ExercisesScreen } from "../features/exercises/ExercisesScreen";
import { ImportScreen } from "../features/plan/ImportScreen";
import { NewPlanScreen } from "../features/plan/NewPlanScreen";
import { PlanScreen } from "../features/plan/PlanScreen";
import { StarterScreen } from "../features/plan/StarterScreen";
import { TemplateScreen } from "../features/plan/TemplateScreen";
import { FinishScreen } from "../features/session/FinishScreen";
import { SessionScreen } from "../features/session/SessionScreen";
import { SettingsScreen } from "../features/settings/SettingsScreen";
import { SyncBridge } from "../features/sync/SyncBridge";
import { TrainScreen } from "../features/train/TrainScreen";
import { WorkoutScreen } from "../features/train/WorkoutScreen";
import { I18nProvider, useI18n } from "../i18n";
import { SportProvider, useCommand, useSport } from "../shared/data";
import { useNames } from "../shared/hooks";
import { SyncLine } from "../shared/syncUi";
import { DemoBanner } from "../shared/ui";
import { go, href, tabOf, useRoute } from "./route";

function NavLink({ to, children, ...rest }: NavLinkProps) {
  return (
    <a href={to} {...rest}>
      {children}
    </a>
  );
}

/** Шестірня в шапці Тренування (телефон): Налаштування. На ширших екранах — пункт рейки. */
function SettingsLink() {
  const { t } = useI18n();
  return (
    <IconButton icon="tune" label={t("nav.settings")} onClick={() => go({ tab: "settings" })} />
  );
}

/** Низ сайдбару ПК: «Активний план · тиждень N з M» і джерело бібліотеки. */
function SidebarFooter() {
  const { t } = useI18n();
  const { name } = useNames();
  const q = useCommand<TodayResult>("sport.workout.today", {});
  const plan = q.data?.plan;
  return (
    <div className="flex flex-col gap-3">
      {plan && (
        <div className="flex flex-col gap-1">
          <span className="t-label-sm text-on-surface-muted">{t("plan.active")}</span>
          <span className="t-body-md">{name(plan)}</span>
          {q.data?.week && (
            <span className="t-body-md text-on-surface-variant">
              {t("train.week", { week: q.data.week.week, of: plan.lengthWeeks })}
            </span>
          )}
        </div>
      )}
      <SyncLine />
      <span className="t-body-md text-on-surface-muted">{t("library.source")}</span>
    </div>
  );
}

function Shell() {
  const { t } = useI18n();
  const { mock, readOnly } = useSport();
  const route = useRoute();
  const layout = useLayoutClass();
  const tab = tabOf(route);
  const item = (id: "train" | "plan" | "analytics" | "exercises", icon: string) => ({
    id,
    to: href(
      id === "plan"
        ? { tab: "plan", dayId: null }
        : id === "train"
          ? { tab: "train" }
          : { tab: id },
    ),
    label: t(`nav.${id}`),
    icon,
    active: tab === id,
  });
  const inSession = route.tab === "session" || route.tab === "finish";

  return (
    <AppShell
      brand={t("app.name")}
      brandBadge={mock ? "DEMO" : undefined}
      navLabel={t("nav.label")}
      LinkComponent={NavLink}
      items={[
        item("train", "fitness_center"),
        item("plan", "assignment"),
        item("analytics", "bar_chart"),
        item("exercises", "menu_book"),
      ]}
      footerItems={
        layout === "compact"
          ? undefined
          : [
              {
                id: "settings",
                to: href({ tab: "settings" }),
                label: t("nav.settings"),
                icon: "tune",
                active: route.tab === "settings",
              },
            ]
      }
      sidebarFooter={<SidebarFooter />}
    >
      {mock && !inSession && <DemoBanner />}
      {readOnly && (
        <p
          role="status"
          className="t-body-md bg-surface-high px-4 py-2 text-center text-on-surface"
        >
          {t("readonly.banner")}
        </p>
      )}
      {route.tab === "workout" ? (
        <WorkoutScreen id={route.id} />
      ) : route.tab === "session" ? (
        <SessionScreen />
      ) : route.tab === "finish" ? (
        <FinishScreen />
      ) : route.tab === "plan" ? (
        <PlanScreen
          key={route.planId ?? "active"}
          dayId={route.dayId}
          {...(route.planId ? { planId: route.planId } : {})}
        />
      ) : route.tab === "plan-new" ? (
        <NewPlanScreen />
      ) : route.tab === "plan-template" ? (
        <TemplateScreen step={route.step} />
      ) : route.tab === "plan-import" ? (
        <ImportScreen />
      ) : route.tab === "plan-starter" ? (
        <StarterScreen id={route.id} />
      ) : route.tab === "analytics" ? (
        <AnalyticsScreen view={route.view ?? "overview"} exerciseKey={route.key ?? null} />
      ) : route.tab === "exercises" ? (
        <ExercisesScreen exerciseKey={route.key ?? null} muscle={route.muscle ?? null} />
      ) : route.tab === "settings" ? (
        <SettingsScreen />
      ) : (
        <TrainScreen settingsAction={layout === "compact" ? <SettingsLink /> : undefined} />
      )}
    </AppShell>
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
      <Skeleton className="h-72 rounded-xl" />
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 7 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: статичний скелетон
          <Skeleton key={i} className="aspect-square rounded-full" />
        ))}
      </div>
    </main>
  );
}

export function App() {
  return (
    <I18nProvider>
      <LayoutProvider>
        <SportProvider fallback={(state) => <Boot state={state} />}>
          <SyncBridge />
          <Shell />
        </SportProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
