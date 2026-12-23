import { AppShell, MetaLabel, type NavItem, ProgressBar } from "@study/ui";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useLayoutEffect } from "react";
import { AiConsentSheet } from "../shared/ai/consent";
import { useT } from "../shared/i18n";
import { useSettings } from "../shared/settings/store";
import { useMinutes } from "../shared/stats/minutes";
import { useAutoSync } from "../shared/sync/useAutoSync";
import { RouterLink } from "./RouterLink";
import { worldOf } from "./worlds";

// Розділи верхнього рівня (docs/adr/0006-navigation-worlds.md): кожен відповідає на одне питання.
const SECTIONS = [
  { id: "home", to: "/", icon: "home", match: (p: string) => p === "/" || p === "/review" },
  {
    id: "library",
    to: "/library",
    icon: "menu_book",
    match: (p: string) => p.startsWith("/library"),
  },
  {
    id: "courses",
    to: "/courses",
    icon: "school",
    match: (p: string) => p.startsWith("/courses"),
  },
  {
    id: "languages",
    to: "/languages",
    icon: "music_note",
    match: (p: string) => p.startsWith("/languages"),
  },
  { id: "brain", to: "/brain", icon: "neurology", match: (p: string) => p.startsWith("/brain") },
] as const;

export function AppLayout() {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const goal = useSettings((s) => s.goalMinutes);
  const { today, refresh } = useMinutes();
  useAutoSync();

  const world = worldOf(pathname);
  // До першого кадру нового екрана — інакше він спалахує в кольорі попереднього розділу.
  useLayoutEffect(() => {
    document.documentElement.dataset.world = world;
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--c-bg").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [world]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: перехід між екранами — привід перечитати
  useEffect(() => void refresh(), [pathname, refresh]);

  const items: NavItem[] = SECTIONS.map((s) => ({
    id: s.id,
    to: s.to,
    icon: s.icon,
    label: t(`nav.${s.id}`),
    active: s.match(pathname),
  }));
  // На телефоні в нижній панелі п'ять місць: прогрес відкривається з «Сьогодні».
  const footerItems: NavItem[] = [
    {
      id: "progress",
      to: "/progress",
      icon: "insights",
      label: t("nav.progress"),
      active: pathname.startsWith("/progress"),
    },
    {
      id: "settings",
      to: "/settings",
      icon: "settings",
      label: t("nav.settings"),
      active: pathname.startsWith("/settings"),
    },
  ];
  const done = Math.round(today);

  return (
    <AppShell
      brand={
        <span className="flex items-center gap-2">
          <img src="/favicon.png" alt="" className="size-7" />
          {t("app.name")}
        </span>
      }
      items={items}
      footerItems={footerItems}
      navLabel={t("nav.label")}
      LinkComponent={RouterLink}
      sidebarFooter={
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <MetaLabel>{t("goal.title")}</MetaLabel>
            <span className="t-mono-md tabular-nums">
              {t("goal.progress", { done, total: goal })}
            </span>
          </div>
          <ProgressBar value={today / goal} label={t("goal.title")} />
        </div>
      }
    >
      <Outlet />
      <AiConsentSheet />
    </AppShell>
  );
}
