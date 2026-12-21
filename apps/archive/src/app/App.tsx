import {
  type Icon,
  MagnifyingGlass,
  Newspaper,
  Plus,
  SquaresFour,
  Tray,
} from "@phosphor-icons/react";
import { cn, LayoutProvider, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { CaptureSheet, ShareSheet } from "../features/capture/CaptureSheet";
import { useIncomingShare } from "../features/capture/useIncomingShare";
import { InboxScreen } from "../features/inbox/InboxScreen";
import { ItemScreen } from "../features/item/ItemScreen";
import { NewsScreen } from "../features/news/NewsScreen";
import { SourcesScreen } from "../features/news/SourcesScreen";
import { SearchScreen } from "../features/search/SearchScreen";
import { BackupTopicsScreen } from "../features/settings/BackupTopicsScreen";
import { SettingsScreen } from "../features/settings/SettingsScreen";
import { TopicsScreen } from "../features/topics/TopicsScreen";
import { TrashScreen } from "../features/trash/TrashScreen";
import { I18nProvider, useT } from "../i18n";
import { ArchiveProvider, useArchive } from "../shared/data";
import { type Notice, NoticeBar } from "../shared/Notice";
import { href, type Route, useRoute } from "./route";

type Tab = "inbox" | "news" | "search" | "topics";

const TABS: {
  id: Tab;
  icon: Icon;
  label: "nav.inbox" | "nav.news" | "nav.search" | "nav.topics";
}[] = [
  { id: "inbox", icon: Tray, label: "nav.inbox" },
  { id: "news", icon: Newspaper, label: "nav.news" },
  { id: "search", icon: MagnifyingGlass, label: "nav.search" },
  { id: "topics", icon: SquaresFour, label: "nav.topics" },
];

function screenFor(route: Route): ReactNode {
  switch (route.tab) {
    case "news":
      return route.view === "sources" ? <SourcesScreen /> : <NewsScreen />;
    case "search":
      return <SearchScreen />;
    case "topics":
      return <TopicsScreen list={route.list} />;
    case "settings":
      return route.view === "backup-topics" ? <BackupTopicsScreen /> : <SettingsScreen />;
    case "trash":
      return <TrashScreen />;
    case "item":
      return <ItemScreen id={route.id} />;
    default:
      return <InboxScreen />;
  }
}

/**
 * Оболонка як у Flutter-версії: чорне полотно, 4 вкладки з пігулкою активної,
 * білий FAB «+». На телефоні вертикально — нижня панель, інакше — рейка ліворуч.
 */
function Shell() {
  const t = useT();
  const route = useRoute();
  const layout = useLayoutClass();
  const [capture, setCapture] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const { incoming, clear } = useIncomingShare();
  // Новий Share замінює те, що на екрані: шторку з FAB закриваємо.
  useEffect(() => {
    if (incoming) setCapture(false);
  }, [incoming]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  // Сповіщення про завантаження на Android малює плагін: тексти — мовою інтерфейсу.
  const { state } = useArchive();
  const downloader = state.status === "ready" ? state.platform.downloader : null;
  useEffect(() => {
    void downloader
      ?.setLabels({
        channel: t("notify.downloads"),
        title: t("notify.downloading"),
        cancel: t("item.dl.cancel"),
      })
      .catch((e: unknown) => console.error(e));
  }, [downloader, t]);
  const rail = layout !== "compact";
  // Налаштування й запис — екрани «углиб»: без нижньої панелі, лише стрілка назад.
  const pushed =
    route.tab === "settings" ||
    route.tab === "trash" ||
    route.tab === "item" ||
    (route.tab === "news" && route.view === "sources");
  const active: Tab | null = pushed ? null : (route.tab as Tab);
  const showFab = route.tab === "inbox";

  const nav = (
    <nav
      aria-label={t("nav.label")}
      className={cn(
        "flex bg-bg",
        rail
          ? "sticky top-0 h-dvh w-[var(--shell-rail-w)] shrink-0 flex-col items-center gap-4 pt-[calc(var(--safe-top)+var(--s-6))] pl-safe"
          : "fixed inset-x-0 bottom-0 z-20 justify-around pt-2 pb-safe",
      )}
    >
      {TABS.map(({ id, icon: Glyph, label }) => {
        const on = active === id;
        return (
          <a
            key={id}
            href={href({ tab: id })}
            aria-current={on ? "page" : undefined}
            className={cn(
              "group flex min-w-16 flex-col items-center gap-1 pb-2 transition-state",
              on ? "text-on-surface" : "text-on-surface-muted hover:text-on-surface-variant",
            )}
          >
            <span
              className={cn(
                "flex h-10 w-16 items-center justify-center rounded-full transition-state",
                on && "bg-surface-high",
              )}
            >
              <Glyph size={26} weight={on ? "fill" : "regular"} aria-hidden />
            </span>
            <span className="t-label">{t(label)}</span>
          </a>
        );
      })}
    </nav>
  );

  return (
    <div className={cn("flex min-h-dvh bg-bg text-on-surface", rail ? "flex-row" : "flex-col")}>
      {rail && !pushed && nav}
      <main className={cn("flex min-w-0 flex-1 justify-center", !rail && !pushed && "pb-24")}>
        <div className="flex w-full max-w-content flex-col">{screenFor(route)}</div>
      </main>
      {!rail && !pushed && nav}
      {showFab && (
        <button
          type="button"
          onClick={() => setCapture(true)}
          title={t("capture.tooltip")}
          aria-label={t("capture.tooltip")}
          className={cn(
            "fixed right-5 z-30 flex size-fab items-center justify-center rounded-full bg-primary text-on-primary transition-state hover:opacity-90",
            rail ? "bottom-6" : "bottom-28",
          )}
        >
          <Plus size={28} weight="bold" aria-hidden />
        </button>
      )}
      <CaptureSheet open={capture} onOpenChange={setCapture} onNotice={setNotice} />
      {incoming && (
        <ShareSheet key={incoming.key} draft={incoming.draft} onNotice={setNotice} onDone={clear} />
      )}
      <NoticeBar notice={notice} />
    </div>
  );
}

export function App() {
  return (
    <I18nProvider>
      <LayoutProvider>
        <ArchiveProvider>
          <Shell />
        </ArchiveProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
