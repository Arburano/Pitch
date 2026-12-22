import { AppShell, MetaLabel, type NavItem, ProgressBar } from "@study/ui";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { useT } from "../shared/i18n";
import { useAutoSync } from "../shared/sync/useAutoSync";
import { RouterLink } from "./RouterLink";

// П'ять розділів верхнього рівня — кожен відповідає на одне питання (docs/adr/0003-navigation-courses.md):
// Сьогодні — що робити зараз? Курси — що я вивчаю? Практика — як закріпити?
// Тренування — розім'яти мозок. Прогрес — що я вже знаю?
const SECTIONS = [
  { id: "home", to: "/", icon: "today", match: (p: string) => p === "/" },
  { id: "courses", to: "/courses", icon: "school", match: (p: string) => p.startsWith("/courses") },
  {
    id: "practice",
    to: "/practice",
    icon: "exercise",
    match: (p: string) => p.startsWith("/practice"),
  },
  {
    id: "training",
    to: "/training",
    icon: "neurology",
    match: (p: string) => p.startsWith("/training"),
  },
  {
    id: "progress",
    to: "/progress",
    icon: "insights",
    match: (p: string) => p.startsWith("/progress"),
  },
] as const;

export function AppLayout() {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useAutoSync();

  const items: NavItem[] = SECTIONS.map((s) => ({
    id: s.id,
    to: s.to,
    icon: s.icon,
    label: t(`nav.${s.id}`),
    active: s.match(pathname),
  }));
  const footerItems: NavItem[] = [
    {
      id: "settings",
      to: "/settings",
      icon: "settings",
      label: t("nav.settings"),
      active: pathname.startsWith("/settings"),
    },
  ];

  // Ціль дня: поки немає даних активності (етап 2) — 0 хв.
  const goal = { done: 0, total: 45 };

  return (
    <AppShell
      brand={
        <span className="flex items-center gap-2">
          <img src="/favicon.png" alt="" className="size-7" />
          {t("app.name")}
        </span>
      }
      brandBadge={t("app.sectionHub")}
      items={items}
      footerItems={footerItems}
      navLabel={t("nav.label")}
      LinkComponent={RouterLink}
      sidebarFooter={
        <div className="flex flex-col gap-2">
          <MetaLabel>{t("goal.title")}</MetaLabel>
          <div className="flex items-baseline justify-between">
            <span className="t-mono-md">{t("goal.progress", goal)}</span>
            <MetaLabel>{Math.round((goal.done / goal.total) * 100)}%</MetaLabel>
          </div>
          <ProgressBar value={goal.done / goal.total} label={t("goal.title")} />
        </div>
      }
    >
      <Outlet />
    </AppShell>
  );
}
