import { Button, LayoutProvider, Skeleton, useLayoutClass } from "@study/ui";
import type { CompleteResult, TaskView, TimeEntryView, TimerView } from "@study/workspace-module";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentDock } from "../features/agent/AgentDock";
import { AgentProvider } from "../features/agent/AgentProvider";
import { AgentScreen, ProposalsScreen } from "../features/agent/AgentScreen";
import { FocusBridge } from "../features/focus/FocusBridge";
import { MirrorBridge } from "../features/mirror/MirrorBridge";
import { NotesScreen } from "../features/notes/NotesScreen";
import { INBOX_FOLDER, NotesProvider } from "../features/notes/NotesSheets";
import { NotifyBridge } from "../features/notify/NotifyBridge";
import { ProjectScreen } from "../features/projects/ProjectScreen";
import { ProjectSheet } from "../features/projects/ProjectSheet";
import { ProjectsScreen } from "../features/projects/ProjectsScreen";
import { QuickAddSheet } from "../features/quick/QuickAddSheet";
import { DayReportScreen } from "../features/review/DayReportScreen";
import { ReviewScreen } from "../features/review/ReviewScreen";
import { SyncBridge } from "../features/sync/SyncBridge";
import { SubtasksConfirm } from "../features/task/SubtasksConfirm";
import { TaskSheet } from "../features/task/TaskSheet";
import { MiniBar } from "../features/timer/MiniBar";
import { TimerAlerts } from "../features/timer/TimerAlerts";
import { TimerSheet, TimerStartSheet } from "../features/timer/TimerSheets";
import { DayPlanScreen } from "../features/today/DayPlanScreen";
import { DayTemplateScreen } from "../features/today/DayTemplateScreen";
import { TodayScreen } from "../features/today/TodayScreen";
import { UsageBridge } from "../features/usage/UsageBridge";
import { I18nProvider, useI18n } from "../i18n";
import {
  errorMessage,
  ReadOnlyError,
  useCommand,
  useWorkspace,
  WorkspaceProvider,
} from "../shared/data";
import { activeElement, returnFocus } from "../shared/focus";
import { todayLocal } from "../shared/format";
import { LanguageToggle } from "../shared/LanguageToggle";
import { useNotesActions } from "../shared/notes";
import {
  type ProjectActions,
  ProjectActionsContext,
  type ProjectSheetState,
} from "../shared/projectActions";
import { formatDuration } from "../shared/timer";
import { type TimerActions, TimerActionsContext, type TimerTarget } from "../shared/timerActions";
import {
  Empty,
  Fab,
  type NoticeAction,
  NoticeBar,
  type TaskActions,
  TaskActionsContext,
} from "../shared/ui";
import { useRoute } from "./route";
import { WsShell } from "./Shell";

function Shell() {
  const { t } = useI18n();
  const { mock, readOnly, mutate, invoke } = useWorkspace();
  const route = useRoute();
  const layout = useLayoutClass();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ projectId?: string; planDate?: string } | null>(null);
  const [notice, setNotice] = useState<{ text: string; action?: NoticeAction } | null>(null);
  const [timerTarget, setTimerTarget] = useState<TimerTarget | null>(null);
  const [timerOpen, setTimerOpen] = useState(false);
  const [projectSheet, setProjectSheet] = useState<ProjectSheetState | null>(null);
  const [subsAsk, setSubsAsk] = useState<{ task: TaskView; open: number } | null>(null);
  const current = useCommand<TimerView | null>("ws.timer.current", {});
  const view = current.data ?? null;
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
  const closeTimerStart = useCallback(() => {
    setTimerTarget(null);
    returnFocus(opener.current);
  }, []);
  const closeTimer = useCallback(() => {
    setTimerOpen(false);
    returnFocus(opener.current);
  }, []);
  const closeProject = useCallback(() => {
    setProjectSheet(null);
    returnFocus(opener.current);
  }, []);
  const closeSubs = useCallback(() => {
    setSubsAsk(null);
    returnFocus(opener.current);
  }, []);
  /** Відкрита шторка (задача чи таймер) закривається перед іншою: дві vaul-шторки не накладаються. */
  const sheetOpen = useRef(false);
  sheetOpen.current = Boolean(
    taskId || quick || timerTarget || timerOpen || projectSheet || subsAsk,
  );
  useEffect(() => {
    if (!notice) return;
    // Тост із дією («Скасувати») живе довше.
    const timer = setTimeout(
      () => setNotice(null),
      notice.action ? (notice.action.ttl ?? 6000) : 3000,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  // Шторка закривається з анімацією (vaul) — тост з'являється після неї.
  const notify = useCallback((text: string, action?: NoticeAction, delay = 350) => {
    setTimeout(
      () =>
        setNotice({
          text,
          ...(action
            ? {
                action: {
                  label: action.label,
                  ...(action.ttl ? { ttl: action.ttl } : {}),
                  run: () => {
                    setNotice(null);
                    action.run();
                  },
                },
              }
            : {}),
        }),
      delay,
    );
  }, []);
  const showNotice = useCallback(
    (text: string, delay = 350) => notify(text, undefined, delay),
    [notify],
  );

  const actions = useMemo<TaskActions>(
    () => ({
      open: (id) => {
        opener.current = activeElement();
        setTaskId(id);
      },
      quick: (projectId, opts) => {
        opener.current = activeElement();
        setQuick({
          ...(projectId ? { projectId } : {}),
          ...(opts?.planDate ? { planDate: opts.planDate } : {}),
        });
      },
      toggle: (task: TaskView) => {
        const fail = (e: unknown) => {
          console.error("workspace: toggling the task failed", e);
          showNotice(
            e instanceof ReadOnlyError
              ? t("readonly.error")
              : t("task.error", { message: errorMessage(e) }),
            0,
          );
        };
        if (task.status === "done") {
          mutate<TaskView>("ws.task.reopen", { id: task.id }).catch(fail);
          return;
        }
        // Відкриті підзадачі — спершу спитати, чи завершити й їх.
        const from = activeElement();
        invoke<TaskView[]>("ws.task.list", { parentId: task.id, open: true })
          .then((subs) => {
            if (subs.length > 0) {
              opener.current = from;
              setSubsAsk({ task, open: subs.length });
              return;
            }
            return mutate<CompleteResult>("ws.task.complete", { id: task.id }).then(() =>
              showNotice(t("task.completed"), 0),
            );
          }, fail)
          .catch(fail);
      },
    }),
    [mutate, invoke, showNotice, t],
  );
  const answerSubs = useCallback(
    (withSubtasks: boolean) => {
      const ask = subsAsk;
      setSubsAsk(null);
      if (!ask) return;
      mutate<CompleteResult>("ws.task.complete", { id: ask.task.id, withSubtasks }).then(
        () => showNotice(t("task.completed")),
        (e: unknown) => {
          console.error("workspace: completing the task failed", e);
          showNotice(
            e instanceof ReadOnlyError
              ? t("readonly.error")
              : t("task.error", { message: errorMessage(e) }),
          );
        },
      );
    },
    [subsAsk, mutate, showNotice, t],
  );
  const projectActions = useMemo<ProjectActions>(() => {
    const open = (s: ProjectSheetState) => {
      // Шторка поверх іншої не відкривається (vaul): спершу закрити відкриту.
      const busy = sheetOpen.current;
      if (busy) {
        setTaskId(null);
        setQuick(null);
      } else {
        opener.current = activeElement();
      }
      setTimeout(() => setProjectSheet(s), busy ? 350 : 0);
    };
    return {
      create: (name) => open(name ? { mode: "new", name } : { mode: "new" }),
      edit: (id, opts) => open({ mode: "edit", id, ...(opts?.remove ? { remove: true } : {}) }),
    };
  }, []);

  const timerFail = useCallback(
    (e: unknown) => {
      console.error("workspace: timer action failed", e);
      showNotice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("timer.error", { message: errorMessage(e) }),
        0,
      );
    },
    [showNotice, t],
  );
  const timer = useMemo<TimerActions>(() => {
    const swap = (open: () => void) => {
      const busy = sheetOpen.current;
      if (busy) {
        setTaskId(null);
        setQuick(null);
        setTimerTarget(null);
        setTimerOpen(false);
      } else {
        opener.current = activeElement();
      }
      setTimeout(open, busy ? 350 : 0);
    };
    return {
      current: view,
      start: (target) => swap(() => setTimerTarget(target ?? {})),
      open: () => swap(() => setTimerOpen(true)),
      pause: () => {
        mutate("ws.timer.pause").catch(timerFail);
      },
      resume: () => {
        mutate("ws.timer.resume").catch(timerFail);
      },
      stop: async (note) => {
        try {
          const done = await mutate<TimeEntryView>("ws.timer.stop", note ? { note } : {});
          showNotice(t("timer.stopped", { time: formatDuration(done.durationMs, t) }));
          return true;
        } catch (e) {
          timerFail(e);
          return false;
        }
      },
    };
  }, [view, mutate, showNotice, t, timerFail]);

  const phone = layout === "compact" || layout === "compact-landscape";
  const notesFab =
    route.tab === "notes" && (route.notes === undefined || route.notes.view === "folder");
  const projectsList = route.tab === "projects" && !route.projectId;
  // Список проєктів: FAB «Новий проєкт» лише на телефоні вертикально; landscape — кнопка в шапці.
  const fabTab =
    (route.tab === "today" && route.view !== "template") ||
    (route.tab === "projects" && !(projectsList && layout !== "compact")) ||
    notesFab;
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
      screen =
        route.view === "day" ? (
          <DayReportScreen {...(route.date ? { date: route.date } : {})} />
        ) : (
          <ReviewScreen />
        );
      break;
    case "notes":
      screen = <NotesScreen view={route.notes} />;
      break;
    case "agent":
      screen =
        route.view === "proposals" ? (
          <ProposalsScreen />
        ) : (
          <AgentScreen threadId={route.threadId} />
        );
      break;
    default:
      screen =
        route.view === "template" ? (
          <DayTemplateScreen />
        ) : route.view === "plan" ? (
          <DayPlanScreen />
        ) : (
          <TodayScreen />
        );
  }

  return (
    <TaskActionsContext.Provider value={actions}>
      <ProjectActionsContext.Provider value={projectActions}>
        <TimerActionsContext.Provider value={timer}>
          <NotesProvider onNotice={notify}>
            <AgentProvider route={route} onNotice={notify}>
              <WsShell
                route={route}
                dock={
                  // Шаблон дня на ПК — тиждень на всю ширину з панеллю блоку (SCREENS §20).
                  layout === "expanded" &&
                  route.tab !== "agent" &&
                  !(route.tab === "today" && route.view === "template") ? (
                    <AgentDock />
                  ) : undefined
                }
                footer={<LanguageToggle />}
                miniBar={
                  view
                    ? (variant: "bar" | "top" | "rail") => <MiniBar view={view} variant={variant} />
                    : undefined
                }
              >
                {/* Чат агента займає рівно екран — банер демо там зайвий (шапка каже «Демо-модель»). */}
                {mock && !(route.tab === "agent" && route.view !== "proposals") && (
                  <p className="t-caption border-b border-outline-variant px-4 py-1.5 pt-[calc(var(--s-2)+var(--safe-top))] text-center text-on-surface-muted">
                    {t("mock.banner")}
                  </p>
                )}
                {readOnly && (
                  <p
                    role="status"
                    className="t-body bg-surface-high px-4 py-2 text-center text-on-surface"
                  >
                    {t("readonly.banner")}
                  </p>
                )}
                {/* Landscape: FAB стоїть у власному правому «жолобі» й не лягає на рядки. */}
                {layout === "compact-landscape" && fabTab ? (
                  <div className="pr-fab">{screen}</div>
                ) : (
                  screen
                )}
              </WsShell>
              {phone && fabTab && projectsList && (
                <Fab
                  icon="create_new_folder"
                  label={t("projects.add")}
                  onClick={() => projectActions.create()}
                  raised={layout === "compact"}
                  lifted={layout === "compact" && view !== null}
                />
              )}
              {phone && fabTab && !notesFab && !projectsList && (
                <Fab
                  label={t("today.newTask")}
                  onClick={() =>
                    route.tab === "today" && route.view === "plan"
                      ? actions.quick(undefined, { planDate: todayLocal() })
                      : actions.quick(route.tab === "projects" ? route.projectId : undefined)
                  }
                  raised={layout === "compact"}
                  lifted={layout === "compact" && view !== null}
                />
              )}
              {phone && notesFab && (
                <NotesFab
                  folder={
                    route.tab === "notes" && route.notes?.view === "folder"
                      ? route.notes.folder
                      : undefined
                  }
                  raised={layout === "compact"}
                  lifted={layout === "compact" && view !== null}
                />
              )}
              <TaskSheet taskId={taskId} onClose={closeTask} onNotice={showNotice} />
              <QuickAddSheet target={quick} onClose={closeQuick} onNotice={showNotice} />
              <TimerStartSheet
                target={timerTarget}
                onClose={closeTimerStart}
                onNotice={showNotice}
              />
              <TimerSheet
                open={timerOpen}
                loading={current.status === "loading"}
                view={view}
                onClose={closeTimer}
              />
              <ProjectSheet state={projectSheet} onClose={closeProject} onNotice={notify} />
              <SubtasksConfirm target={subsAsk} onAnswer={answerSubs} onClose={closeSubs} />
              <TimerAlerts view={view} onNotice={showNotice} />
              <NotifyBridge inboxFolder={INBOX_FOLDER} onNotice={showNotice} />
              <MirrorBridge onNotice={notify} />
              <SyncBridge />
              <UsageBridge />
              <FocusBridge />
              <NoticeBar
                text={
                  taskId || quick || timerTarget || timerOpen || projectSheet || subsAsk
                    ? null
                    : (notice?.text ?? null)
                }
                action={notice?.action ?? null}
                raised={layout === "compact"}
                lifted={layout === "compact" && view !== null}
              />
            </AgentProvider>
          </NotesProvider>
        </TimerActionsContext.Provider>
      </ProjectActionsContext.Provider>
    </TaskActionsContext.Provider>
  );
}

/** FAB «Нова нотатка» (домівка — у «Вхідні», папка — у неї). */
function NotesFab({
  folder,
  raised,
  lifted,
}: {
  folder: string | undefined;
  raised: boolean;
  lifted: boolean;
}) {
  const { t } = useI18n();
  const notes = useNotesActions();
  return (
    <Fab
      icon="edit"
      label={t("notes.new")}
      onClick={() => notes.newNote(folder ?? INBOX_FOLDER)}
      raised={raised}
      lifted={lifted}
    />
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
