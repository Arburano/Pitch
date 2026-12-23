import type { FolderNode } from "@study/notes-module";
import { cn, Icon, useLayoutClass } from "@study/ui";
import type { ProjectWithStats } from "@study/workspace-module";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { usePendingProposals } from "../shared/agent";
import { projectIcon } from "../shared/board";
import { useCommand } from "../shared/data";
import { FolderTree, useNotesActions } from "../shared/notes";
import { folderOf } from "../shared/notesFormat";
import { useProjectActions } from "../shared/projectActions";
import { LiveSpark, SparkGlyph } from "../shared/Spark";
import { SyncLine } from "../shared/syncUi";
import { href, type Route, type Tab } from "./route";

interface NavEntry {
  tab: Tab;
  /** `null` — Іскра: у меню телефона жива, у рейці ПК силует. */
  icon: string | null;
  label: string;
}

function useNav(): NavEntry[] {
  const { t } = useI18n();
  return [
    { tab: "today", icon: "event_available", label: t("nav.today") },
    { tab: "projects", icon: "folder", label: t("nav.projects") },
    { tab: "agent", icon: null, label: t("nav.agent") },
    { tab: "notes", icon: "description", label: t("nav.notes") },
    { tab: "review", icon: "bar_chart", label: t("nav.review") },
  ];
}

/**
 * Оболонка Workspace (design/workspace/iskra): expanded — рейка 232px з 5 пунктами й активними
 * проєктами, Іскра — у правій панелі; medium / compact-landscape — рейка з іконок з Іскрою
 * посередині; compact — нижнє меню, посередині якого стоїть Іскра. На вкладці «Агент» вона
 * перелітає на екран, а в меню лишається її силует.
 */
export function WsShell({
  route,
  miniBar,
  dock,
  children,
}: {
  route: Route;
  /** Агент праворуч (ПК): панель або згорнута смуга. */
  dock?: ReactNode;
  /** Міні-панель активного таймера: compact — над вкладками, ПК — у підвалі рейки, інакше — зверху. */
  miniBar?: (variant: "bar" | "top" | "rail") => ReactNode;
  children: ReactNode;
}) {
  const layout = useLayoutClass();
  const nav = useNav();
  return (
    // Світіння Іскри біля правого краю не розширює сторінку.
    <div className="flex min-h-dvh overflow-x-clip bg-bg text-on-surface">
      {layout === "expanded" && <Rail nav={nav} route={route} footer={miniBar?.("rail")} />}
      {(layout === "medium" || layout === "compact-landscape") && (
        <IconRail nav={nav} route={route} />
      )}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          // Розмова — рівно на висоту вікна: гортаються лише повідомлення.
          sparkOnScreen(route) && "h-dvh",
          layout === "compact" &&
            (miniBar
              ? "pb-[calc(var(--shell-bottomnav-h)+var(--ws-minibar)+var(--safe-bottom))]"
              : "pb-[calc(var(--shell-bottomnav-h)+var(--safe-bottom))]"),
        )}
      >
        {(layout === "medium" || layout === "compact-landscape") && miniBar?.("top")}
        {children}
      </div>
      {layout === "compact" && !sparkOnScreen(route) && (
        <div className="nav-fade z-10" aria-hidden="true" />
      )}
      {layout === "expanded" && dock}
      {layout === "compact" && miniBar?.("bar")}
      {layout === "compact" && <BottomNav nav={nav} route={route} />}
    </div>
  );
}

function Rail({ nav, route, footer }: { nav: NavEntry[]; route: Route; footer?: ReactNode }) {
  const { t } = useI18n();
  const activeId = route.tab === "projects" ? route.projectId : undefined;
  return (
    <aside className="sticky top-0 flex h-dvh w-(--ws-rail) shrink-0 flex-col gap-1 border-r border-outline-variant bg-surface-low px-3.5 pt-[calc(var(--s-6)+var(--safe-top))] pb-[calc(var(--s-6)+var(--safe-bottom))] pl-[calc(var(--s-3)+var(--safe-left))]">
      <p className="t-headline px-3 pb-5">{t("app.name")}</p>
      <nav aria-label={t("nav.label")} className="flex flex-col gap-1">
        {nav.map((item) => {
          const active = route.tab === item.tab && !(item.tab === "projects" && activeId);
          const current = route.tab === item.tab;
          return (
            <a
              key={item.tab}
              href={href({ tab: item.tab } as Route)}
              aria-current={current ? "page" : undefined}
              className={cn(
                "t-task flex h-11 items-center gap-3.5 rounded-xl px-3 transition-state",
                current
                  ? "bg-surface-high text-on-surface"
                  : "text-on-surface-variant hover:bg-surface-high hover:text-on-surface",
              )}
            >
              <span className={cn("inline-flex", (current || !item.icon) && "text-accent")}>
                {item.icon ? (
                  <Icon name={item.icon} filled={active} size={20} />
                ) : (
                  <SparkGlyph size={20} />
                )}
              </span>
              <span className="flex-1 truncate">{item.label}</span>
              {item.tab === "agent" && <AgentBadge />}
            </a>
          );
        })}
      </nav>
      {route.tab === "notes" ? (
        <RailFolders route={route} />
      ) : (
        <ActiveProjects activeId={activeId} />
      )}
      <div className="flex-1" />
      <div className="flex flex-col gap-3 px-1">
        {footer}
        <SyncLine />
      </div>
    </aside>
  );
}

/** Дерево тек сховища під пунктами рейки (вкладка «Нотатки», D3). */
function RailFolders({ route }: { route: Route }) {
  const { t } = useI18n();
  const notes = useNotesActions();
  const tree = useCommand<FolderNode>("notes.folder.list", {});
  const view = route.tab === "notes" ? route.notes : undefined;
  const selected =
    view?.view === "folder" ? view.folder : view?.view === "note" ? folderOf(view.path) : null;
  return (
    <>
      <p className="t-meta px-3 pt-5 pb-1.5 font-normal text-on-surface-muted">
        {tree.data ? t("notes.railTitle", { n: tree.data.total }) : t("notes.vault")}
      </p>
      <div className="-mx-1.5 min-h-0 overflow-y-auto">
        {tree.data && (
          <FolderTree
            root={tree.data}
            selected={selected}
            onSelect={(p) => notes.openFolder(p)}
            size="sm"
            label={t("notes.folders")}
          />
        )}
      </div>
    </>
  );
}

function ActiveProjects({ activeId }: { activeId: string | undefined }) {
  const { t } = useI18n();
  const projectActions = useProjectActions();
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { status: "active" });
  return (
    <>
      <p className="t-meta px-3 pt-5 pb-1.5 font-normal text-on-surface-muted">
        {t("nav.activeProjects")}
      </p>
      <ul className="flex min-h-0 flex-col overflow-y-auto">
        {projects.data?.map((p) => (
          <li key={p.id}>
            <a
              href={href({ tab: "projects", projectId: p.id })}
              aria-current={p.id === activeId ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-3 rounded-lg px-3 transition-state touch:h-11",
                p.id === activeId
                  ? "bg-surface-high text-on-surface"
                  : "text-on-surface-variant hover:text-on-surface",
              )}
            >
              {p.icon ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex shrink-0",
                    p.id === activeId ? "text-accent" : "text-on-surface-muted",
                  )}
                >
                  <Icon name={projectIcon(p.icon)} size={16} />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    "mx-1 size-2 shrink-0 rounded-sm",
                    p.id === activeId ? "bg-accent" : "bg-surface-bright",
                  )}
                />
              )}
              <span className="t-label flex-1 truncate font-normal">{p.name}</span>
              <span className="t-caption tabular-nums text-on-surface-muted">{p.counts.open}</span>
            </a>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => projectActions.create()}
            aria-label={t("projects.add")}
            title={t("projects.add")}
            className="t-label flex h-9 w-full items-center gap-3 rounded-lg px-3 font-normal text-on-surface-muted transition-state hover:bg-surface-high hover:text-on-surface touch:h-11"
          >
            <Icon name="add" size={16} />
            {t("projects.addShort")}
          </button>
        </li>
      </ul>
    </>
  );
}

/** Іскра зараз на екрані «Агент», а не в меню. */
const sparkOnScreen = (route: Route) => route.tab === "agent" && route.view !== "proposals";

function IconRail({ nav, route }: { nav: NavEntry[]; route: Route }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav.label")}
      className="bg-rail sticky top-0 z-10 flex h-dvh w-[calc(var(--shell-rail-w)+var(--safe-left))] shrink-0 flex-col items-center justify-center border-r border-outline-variant pt-[calc(var(--s-2)+var(--safe-top))] pb-[calc(var(--s-2)+var(--safe-bottom))] pl-(--safe-left)"
    >
      {nav.map((item) => {
        const current = route.tab === item.tab;
        return (
          <a
            key={item.tab}
            href={href({ tab: item.tab } as Route)}
            aria-current={current ? "page" : undefined}
            title={item.label}
            className={cn(
              "flex min-h-11 w-full flex-1 flex-col items-center justify-center gap-1 transition-state",
              item.icon ? "max-h-18" : "max-h-32 flex-[2]",
              current ? "text-on-surface" : "text-on-surface-muted hover:text-on-surface",
            )}
          >
            {item.icon ? (
              <span className={cn("inline-flex", current && "text-accent")}>
                <Icon name={item.icon} filled={current} size={24} />
              </span>
            ) : (
              <SparkSlot route={route} size="rail" />
            )}
            <span className="t-nav">{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

function BottomNav({ nav, route }: { nav: NavEntry[]; route: Route }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav.label")}
      className="bg-nav fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-outline-variant px-1.5 pb-safe"
    >
      {nav.map((item) => {
        const current = route.tab === item.tab;
        return (
          <a
            key={item.tab}
            href={href({ tab: item.tab } as Route)}
            aria-current={current ? "page" : undefined}
            className={cn(
              "relative flex h-(--shell-bottomnav-h) flex-col items-center gap-1 transition-state",
              item.icon ? "justify-center" : "justify-end pb-4",
              current ? "text-on-surface" : "text-on-surface-muted",
            )}
          >
            {item.icon ? (
              <span className={cn("inline-flex", current && "text-accent")}>
                <Icon name={item.icon} filled={current} size={24} />
              </span>
            ) : (
              <span className="absolute top-[calc(-1*var(--ws-spark-rise))]">
                <SparkSlot route={route} size="nav" />
              </span>
            )}
            <span className="t-nav">{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

/** Місце Іскри в меню: вона сама з лічильником пропозицій або силует, поки вона на екрані. */
function SparkSlot({ route, size }: { route: Route; size: "nav" | "rail" }) {
  const { t } = useI18n();
  const n = usePendingProposals();
  const away = sparkOnScreen(route);
  return (
    <span
      className={cn(
        "relative flex items-center justify-center",
        size === "nav" ? "size-(--ws-spark-nav)" : "size-(--ws-spark-rail)",
      )}
    >
      {away ? (
        <SparkGlyph size={size === "nav" ? 52 : 44} className="text-(--c-spark-hole)" />
      ) : (
        <LiveSpark size={size} />
      )}
      {n > 0 && (
        <span className="absolute -top-0.5 -right-1.5">
          <Count n={n} label={t("agent.proposalsBadge", { n })} />
        </span>
      )}
    </span>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return (
    <span
      title={label}
      className="t-meta flex h-5.5 min-w-5.5 items-center justify-center rounded-full bg-on-surface px-1.5 font-bold text-bg tabular-nums"
    >
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Лічильник пропозицій біля «Агент» у рейці ПК. */
function AgentBadge() {
  const { t } = useI18n();
  const n = usePendingProposals();
  return n > 0 ? <Count n={n} label={t("agent.proposalsBadge", { n })} /> : null;
}
