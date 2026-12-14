import { Button, LayoutProvider, Skeleton, useLayoutClass } from "@study/ui";
import type { CompleteResult, TaskView } from "@study/workspace-module";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProjectScreen } from "../features/projects/ProjectScreen";
import { ProjectsScreen } from "../features/projects/ProjectsScreen";
import { QuickAddSheet } from "../features/quick/QuickAddSheet";
import { ReviewScreen } from "../features/review/ReviewScreen";
import { SoonScreen } from "../features/soon/SoonScreen";
import { TaskSheet } from "../features/task/TaskSheet";
import { TodayScreen } from "../features/today/TodayScreen";
import { I18nProvider, useI18n } from "../i18n";
import { errorMessage, ReadOnlyError, useWorkspace, WorkspaceProvider } from "../shared/data";
import { LanguageToggle } from "../shared/LanguageToggle";
import { Empty, Fab, NoticeBar, type TaskActions, TaskActionsContext } from "../shared/ui";
import { useRoute } from "./route";
import { WsShell } from "./Shell";

const activeElement = () =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement
    : null;

/**
 * Повернути фокус на кнопку, що відкрила шторку. vaul знімає шторку після анімації й лишає
 * фокус на body (відкриття без Drawer.Trigger), тож чекаємо, доки шторка зникне.
 */
function returnFocus(el: HTMLElement | null) {
  if (!el) return;
  let tries = 0;
  const tick = () => {
    tries++;
    const open = document.querySelector('[role="dialog"]');
    if (!open && el.isConnected) {
      if (!activeElement()) el.focus();
      return;
    }
    if (tries < 40) setTimeout(tick, 50);
  };
  setTimeout(tick, 50);
}

function Shell() {
  const { t } = useI18n();
  const { mock, readOnly, mutate } = useWorkspace();
  const route = useRoute();
  const layout = useLayoutClass();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ projectId?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Кнопка, що відкрила шторку: після закриття фокус повертається на неї. */
  const opener = useRef<HTMLElement | null>(null);
  const closeTask = useCallback(() => {
    setTaskId(null);
    returnFocus(opener.current);
  }, []);
  const closeQuick = useCallback(() => {
    setQuick(null);
    returnFocus(opener.current);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  // Шторка закривається з анімацією (vaul) — тост з'являється після неї.
  const showNotice = useCallback((text: string, delay = 350) => {
    setTimeout(() => setNotice(text), delay);
  }, []);

  const actions = useMemo<TaskActions>(
    () => ({
      open: (id) => {
        opener.current = activeElement();
        setTaskId(id);
      },
      quick: (projectId) => {
        opener.current = activeElement();
        setQuick(projectId ? { projectId } : {});
      },
      toggle: (task: TaskView) => {
        const id = task.status === "done" ? "ws.task.reopen" : "ws.task.complete";
        mutate<CompleteResult | TaskView>(id, { id: task.id }).then(
          () => task.status !== "done" && showNotice(t("task.completed"), 0),
          (e: unknown) => {
            console.error("workspace: toggling the task failed", e);
            showNotice(
              e instanceof ReadOnlyError
                ? t("readonly.error")
                : t("task.error", { message: errorMessage(e) }),
              0,
            );
          },
        );
      },
    }),
    [mutate, showNotice, t],
  );

  const phone = layout === "compact" || layout === "compact-landscape";
  const fabTab = route.tab === "today" || route.tab === "projects";
  let screen: ReactNode;
  switch (route.tab) {
    case "projects":
      screen = route.projectId ? (
        <ProjectScreen key={route.projectId} projectId={route.projectId} onNotice={showNotice} />
      ) : (
        <ProjectsScreen />
      );
      break;
    case "review":
      screen = <ReviewScreen />;
      break;
    case "notes":
      screen = <SoonScreen kind="notes" />;
      break;
    case "agent":
      screen = <SoonScreen kind="agent" />;
      break;
    default:
      screen = <TodayScreen />;
  }

  return (
    <TaskActionsContext.Provider value={actions}>
      <WsShell route={route} footer={<LanguageToggle />}>
        {mock && (
          <p className="t-caption border-b border-outline-variant px-4 py-1.5 pt-[calc(var(--s-2)+var(--safe-top))] text-center text-on-surface-muted">
            {t("mock.banner")}
          </p>
        )}
        {readOnly && (
          <p role="status" className="t-body bg-surface-high px-4 py-2 text-center text-on-surface">
            {t("readonly.banner")}
          </p>
        )}
        {/* Landscape: FAB стоїть у власному правому «жолобі» й не лягає на рядки. */}
        {layout === "compact-landscape" && fabTab ? <div className="pr-fab">{screen}</div> : screen}
      </WsShell>
      {phone && fabTab && (
        <Fab
          label={t("today.newTask")}
          onClick={() => actions.quick(route.tab === "projects" ? route.projectId : undefined)}
          raised={layout === "compact"}
        />
      )}
      <TaskSheet taskId={taskId} onClose={closeTask} onNotice={showNotice} />
      <QuickAddSheet target={quick} onClose={closeQuick} onNotice={showNotice} />
      <NoticeBar text={taskId || quick ? null : notice} raised={layout === "compact"} />
    </TaskActionsContext.Provider>
  );
}

function Boot({ state }: { state: { status: "loading" } | { status: "error"; message: string } }) {
  const { t } = useI18n();
  if (state.status === "error") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center p-6">
        <Empty
          icon="error"
          title={t("state.error")}
          text={state.message}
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
      <Skeleton className="h-36 rounded-xl" />
      <Skeleton className="h-16 rounded-xl" />
      {[0, 1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </main>
  );
}

export function App() {
  return (
    <I18nProvider>
      <LayoutProvider>
        <WorkspaceProvider fallback={(state) => <Boot state={state} />}>
          <Shell />
        </WorkspaceProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
