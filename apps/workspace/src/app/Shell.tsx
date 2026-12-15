import type { ProposalView } from "@study/agent-module";
import type { FolderNode } from "@study/notes-module";
import { cn, Icon, useLayoutClass } from "@study/ui";
import type { ProjectWithStats } from "@study/workspace-module";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { projectIcon } from "../shared/board";
import { useCommand } from "../shared/data";
import { FolderTree, useNotesActions } from "../shared/notes";
import { folderOf } from "../shared/notesFormat";
import { useProjectActions } from "../shared/projectActions";
import { href, type Route, type Tab } from "./route";

interface NavEntry {
  tab: Tab;
  icon: string;
  label: string;
}

function useNav(): NavEntry[] {
  const { t } = useI18n();
  return [
    { tab: "today", icon: "event_available", label: t("nav.today") },
    { tab: "projects", icon: "folder", label: t("nav.projects") },
    { tab: "notes", icon: "description", label: t("nav.notes") },
    { tab: "agent", icon: "diamond", label: t("nav.agent") },
    { tab: "review", icon: "bar_chart", label: t("nav.review") },
  ];
}

/**
 * Оболонка Workspace (design/workspace): expanded — рейка 232px з 5 пунктами й активними
 * проєктами + згорнута смуга агента праворуч; medium / compact-landscape — рейка з іконок;
 * compact — нижня панель з 5 вкладок і акцентною «пігулкою» активної.
 */
export function WsShell({
  route,
  footer,
  miniBar,
  dock,
  children,
}: {
  route: Route;
  /** Агент праворуч (ПК): панель або згорнута смуга. */
  dock?: ReactNode;
  footer?: ReactNode;
  /** Міні-панель активного таймера: compact — над вкладками, ПК — у підвалі рейки, інакше — зверху. */
  miniBar?: (variant: "bar" | "top" | "rail") => ReactNode;
  children: ReactNode;
}) {
  const layout = useLayoutClass();
  const nav = useNav();
  return (
    <div className="flex min-h-dvh bg-bg text-on-surface">
      {layout === "expanded" && (
        <Rail
          nav={nav}
          route={route}
          footer={
            <>
              {miniBar?.("rail")}
              {footer}
            </>
          }
        />
      )}
      {(layout === "medium" || layout === "compact-landscape") && (
        <IconRail nav={nav} route={route} />
      )}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          layout === "compact" &&
            (miniBar
              ? "pb-[calc(var(--shell-bottomnav-h)+var(--ws-minibar)+var(--safe-bottom))]"
              : "pb-[calc(var(--shell-bottomnav-h)+var(--safe-bottom))]"),
        )}
      >
        {(layout === "medium" || layout === "compact-landscape") && miniBar?.("top")}
        {children}
      </div>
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
      <div className="flex items-center gap-2.5 px-3 pb-5">
        <span className="flex size-7 items-center justify-center rounded-md bg-accent text-on-accent">
          <Icon name="check" size={20} />
        </span>
        <span className="t-title">{t("app.name")}</span>
      </div>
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
                "t-label flex h-11 items-center gap-3 rounded-lg px-3 transition-state",
                current
                  ? "bg-surface-high text-on-surface"
                  : "text-on-surface-variant hover:bg-surface-high hover:text-on-surface",
              )}
            >
              <span className={cn("inline-flex", current && "text-accent")}>
                <Icon name={item.icon} filled={active} size={20} />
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
        <p className="t-caption px-2 text-on-surface-muted">{t("nav.sync")}</p>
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
      <p className="t-caption px-3 pt-5 pb-1.5 tracking-wide text-on-surface-muted uppercase">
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
      <p className="t-caption px-3 pt-5 pb-1.5 tracking-wide text-on-surface-muted uppercase">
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

function IconRail({ nav, route }: { nav: NavEntry[]; route: Route }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav.label")}
      className="sticky top-0 flex h-dvh w-[calc(var(--shell-rail-w)+var(--safe-left))] shrink-0 flex-col items-center gap-1 border-r border-outline-variant bg-surface-low px-1 pt-[calc(var(--s-3)+var(--safe-top))] pb-[calc(var(--s-3)+var(--safe-bottom))] pl-[calc(var(--s-1)+var(--safe-left))]"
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
              "flex w-full flex-col items-center gap-0.5 py-1 transition-state",
              current ? "text-on-surface" : "text-on-surface-muted hover:text-on-surface",
            )}
          >
            <span
              className={cn(
                "relative flex h-7 w-12 items-center justify-center rounded-full",
                current && "bg-accent-container text-accent",
              )}
            >
              <Icon name={item.icon} filled={current} size={20} />
              {item.tab === "agent" && <AgentDot />}
            </span>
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
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-outline-variant bg-bg px-1.5 pb-safe"
    >
      {nav.map((item) => {
        const current = route.tab === item.tab;
        return (
          <a
            key={item.tab}
            href={href({ tab: item.tab } as Route)}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-(--shell-bottomnav-h) flex-col items-center justify-center gap-1 transition-state",
              current ? "text-on-surface" : "text-on-surface-muted",
            )}
          >
            <span
              className={cn(
                "relative flex h-7.5 w-14 items-center justify-center rounded-full transition-state",
                current && "bg-accent-container text-accent",
              )}
            >
              <Icon name={item.icon} filled={current} size={20} />
              {item.tab === "agent" && <AgentDot />}
            </span>
            <span className="t-nav">{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

function usePending(): number {
  return useCommand<ProposalView[]>("agent.proposal.list", { status: "pending" }).data?.length ?? 0;
}

/** Лічильник пропозицій біля «Агент» у рейці ПК. */
function AgentBadge() {
  const { t } = useI18n();
  const n = usePending();
  if (n === 0) return null;
  return (
    <span
      title={t("agent.proposalsBadge", { n })}
      className="t-caption flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 font-semibold text-on-accent tabular-nums"
    >
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{t("agent.proposalsBadge", { n })}</span>
    </span>
  );
}

/** Крапка «є пропозиції» на іконці «Агент» (нижня панель, рейка з іконок). */
function AgentDot() {
  const { t } = useI18n();
  const n = usePending();
  if (n === 0) return null;
  return (
    <span className="absolute top-0.5 right-2.5 size-2 rounded-full bg-accent">
      <span className="sr-only">{t("agent.proposalsBadge", { n })}</span>
    </span>
  );
}
