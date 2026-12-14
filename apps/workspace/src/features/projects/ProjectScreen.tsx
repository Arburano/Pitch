import type { NoteSummary } from "@study/notes-module";
import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import type { Project, ProjectWithStats, TaskView } from "@study/workspace-module";
import { type ReactNode, useEffect, useId, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { todayLocal } from "../../shared/format";
import { useNotesActions } from "../../shared/notes";
import {
  FILTERS,
  filterCounts,
  groupByPriority,
  matchesFilter,
  SORTS,
  sortTasks,
  type TaskFilter,
  type TaskSortUi,
} from "../../shared/taskList";
import { useTimerActions } from "../../shared/timerActions";
import {
  ActionButton,
  Empty,
  ErrorCard,
  PriorityMark,
  TaskList,
  TaskRow,
  useTaskActions,
} from "../../shared/ui";
import { FolderContents } from "../notes/FolderContents";
import { TaskEditor } from "../task/TaskEditor";
import { TimeLog } from "./TimeLog";

type Tab = "tasks" | "notes" | "log";

export function ProjectScreen({
  projectId,
  onNotice,
}: {
  projectId: string;
  onNotice(text: string, delay?: number): void;
}) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const actions = useTaskActions();
  const timer = useTimerActions();
  const today = todayLocal();
  const expanded = layout === "expanded";
  const project = useCommand<ProjectWithStats>("ws.project.get", { id: projectId });
  const tasks = useCommand<TaskView[]>("ws.task.list", { projectId, sort: "due" });
  const [tab, setTab] = useState<Tab>("tasks");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [sort, setSort] = useState<TaskSortUi>("priority");
  const [selected, setSelected] = useState<string | null>(null);
  const sortId = useId();
  const folder = project.data?.notesFolder ?? null;
  const notesCount = useCommand<NoteSummary[]>(
    "notes.list",
    { folder: folder ?? "", recursive: true },
    { skip: folder === null },
  );

  const shown = tasks.data
    ? sortTasks(
        tasks.data.filter((x) => matchesFilter(x, filter, today)),
        sort,
        locale,
      )
    : [];
  // На ПК одразу показуємо першу задачу в панелі (D2).
  useEffect(() => {
    if (!expanded || !tasks.data) return;
    if (selected && tasks.data.some((x) => x.id === selected && !x.isDeleted)) return;
    setSelected(shown[0]?.id ?? null);
  }, [expanded, tasks.data, selected, shown[0]?.id]);

  if (project.status === "error") {
    return (
      <ScreenShell
        header={{
          title: t("project.notFound"),
          back: <BackButton />,
        }}
        primary={
          <ErrorCard
            title={t("project.notFound")}
            message={project.message}
            onRetry={project.retry}
          />
        }
      />
    );
  }
  const p = project.data;
  const counts = tasks.data ? filterCounts(tasks.data, today) : null;
  const pct = p?.counts.total ? Math.round((p.counts.done / p.counts.total) * 100) : 0;
  const openTask = (id: string) => (expanded ? setSelected(id) : actions.open(id));

  const head = (
    <div className="flex flex-col gap-3.5">
      {p ? (
        p.goal && <p className="t-task font-normal text-on-surface-variant">{p.goal}</p>
      ) : (
        <Skeleton className="h-6 w-2/3" />
      )}
      <div className="flex items-center gap-3">
        <span
          role="progressbar"
          aria-label={p?.name ?? ""}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className={cn(
            "h-2 flex-1 overflow-hidden rounded-full bg-surface-high",
            expanded && "max-w-(--ws-rail)",
          )}
        >
          <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </span>
        {p && (
          <b className="t-label tabular-nums">
            {p.counts.done}/{p.counts.total}
          </b>
        )}
      </div>
      <div
        role="tablist"
        aria-label={t("project.tabs")}
        className="flex gap-6 border-b border-outline-variant"
      >
        {(["tasks", "notes", "log"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "relative h-11 transition-state",
              tab === id
                ? "t-task font-semibold text-on-surface after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-accent"
                : "t-task text-on-surface-muted hover:text-on-surface",
            )}
          >
            {id === "notes" && folder !== null && notesCount.data
              ? t("project.notesCount", { n: notesCount.data.length })
              : t(`project.${id}`)}
          </button>
        ))}
      </div>
    </div>
  );

  let content: ReactNode;
  if (tab === "notes") {
    content = p ? <ProjectNotes project={p} onNotice={onNotice} /> : <Skeleton className="h-16" />;
  } else if (tab === "log") {
    content = <TimeLog projectId={projectId} tasks={tasks.data} onNotice={onNotice} />;
  } else if (tasks.status === "error") {
    content = <ErrorCard title={t("today.error")} message={tasks.message} onRetry={tasks.retry} />;
  } else if (!tasks.data || !counts) {
    content = (
      <div className="flex flex-col gap-3" aria-busy>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    );
  } else {
    const row = (task: TaskView) => (
      <TaskRow
        key={task.id}
        task={task}
        today={today}
        variant="project"
        selected={expanded && task.id === selected}
        onOpen={openTask}
      />
    );
    content = (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset
            aria-label={t("project.filters")}
            className="fade-x-end -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pr-8 [scrollbar-width:none] expanded:mx-0 expanded:px-0 expanded:pr-0 expanded:[mask-image:none]"
          >
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "t-label h-8 shrink-0 rounded-full px-3 font-medium whitespace-nowrap transition-state touch:h-11",
                  filter === f
                    ? "bg-on-surface text-bg"
                    : "bg-surface-high text-on-surface-variant hover:text-on-surface",
                )}
              >
                {t(`filter.${f}`)} · {counts[f]}
              </button>
            ))}
          </fieldset>
          <label
            htmlFor={sortId}
            className="t-meta flex items-center gap-1.5 text-on-surface-muted"
          >
            <Icon name="swap_vert" size={16} />
            {t("sort.label")} ·
            <select
              id={sortId}
              value={sort}
              onChange={(e) => setSort(e.target.value as TaskSortUi)}
              className="t-meta cursor-pointer rounded-md bg-transparent font-semibold text-on-surface outline-none touch:h-11"
            >
              {SORTS.map((s) => (
                <option key={s} value={s} className="bg-surface">
                  {t(`sort.${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {tasks.data.length === 0 ? (
          <Empty icon="task_alt" title={t("project.empty")} />
        ) : shown.length === 0 ? (
          <p className="t-body py-6 text-center text-on-surface-muted">
            {t("project.filterEmpty")}
          </p>
        ) : expanded && sort === "priority" ? (
          groupByPriority(shown).map((g) => (
            <section key={g.priority}>
              <h2 className="t-section flex items-center gap-2 pt-3 pb-1 font-semibold text-on-surface-variant">
                <PriorityMark priority={g.priority} />
                {t(`prio.group.${g.priority}` as "prio.group.1")}
                <span className="font-medium tracking-normal text-on-surface-muted normal-case">
                  {g.tasks.length}
                </span>
              </h2>
              <TaskList>{g.tasks.map(row)}</TaskList>
            </section>
          ))
        ) : (
          <TaskList>{shown.map(row)}</TaskList>
        )}
      </div>
    );
  }

  const primary =
    layout === "compact-landscape" ? (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-6 pb-fab">
        <div className="sticky top-4">{head}</div>
        <div>{content}</div>
      </div>
    ) : (
      <div className={cn("flex flex-col gap-4", !expanded && "pb-fab")}>
        {head}
        {content}
      </div>
    );

  return (
    <ScreenShell
      header={{
        title: p?.name ?? "…",
        back: expanded ? undefined : <BackButton />,
        actions: expanded ? (
          <>
            <ActionButton icon="timer" onClick={() => timer.start({ projectId })}>
              {t("timer.button")}
            </ActionButton>
            <ActionButton tone="accent" icon="add" onClick={() => actions.quick(projectId)}>
              {t("project.addTask")}
            </ActionButton>
          </>
        ) : (
          <IconButton
            icon="timer"
            label={t("timer.startTitle")}
            onClick={() => timer.start({ projectId })}
          />
        ),
      }}
      primary={primary}
      tertiary={
        expanded && tab === "tasks" ? (
          selected ? (
            <div className="max-h-[calc(100dvh-var(--shell-topbar-h)-var(--s-12))] overflow-y-auto rounded-2xl border border-outline-variant bg-surface-low">
              <TaskEditor
                key={selected}
                taskId={selected}
                variant="panel"
                onDone={(text) => onNotice(text, 0)}
                onClose={() => setSelected(null)}
              />
            </div>
          ) : (
            <Empty icon="touch_app" title={t("project.selectHint")} />
          )
        ) : undefined
      }
    />
  );
}

function BackButton() {
  const { t } = useI18n();
  return (
    <IconButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() => go({ tab: "projects" })}
    />
  );
}

/**
 * Вкладка «Нотатки» проєкту: вміст його папки у сховищі (ті самі рядки, що й «Папка»).
 * Без папки — створити (`notes.folder.ensure`, назва = назва проєкту) і записати в проєкт.
 */
function ProjectNotes({
  project,
  onNotice,
}: {
  project: Project;
  onNotice(text: string, delay?: number): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const notes = useNotesActions();
  const [busy, setBusy] = useState(false);
  const folder = project.notesFolder;
  if (!folder) {
    const create = async () => {
      setBusy(true);
      try {
        const r = await mutate<{ path: string }>("notes.folder.ensure", { path: project.name });
        await mutate("ws.project.update", { id: project.id, notesFolder: r.path });
      } catch (e) {
        console.error("workspace: creating the project folder failed", e);
        onNotice(
          e instanceof ReadOnlyError
            ? t("readonly.error")
            : t("notes.error", { message: errorMessage(e) }),
          0,
        );
      } finally {
        setBusy(false);
      }
    };
    return (
      <Empty
        icon="create_new_folder"
        title={t("project.notesNoFolder")}
        text={t("project.notesNoFolderText", { name: project.name })}
        action={
          <ActionButton tone="accent" icon="create_new_folder" disabled={busy} onClick={create}>
            {t("project.notesCreateFolder")}
          </ActionButton>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => notes.openFolder(folder)}
          className="t-meta inline-flex min-h-9 items-center gap-1.5 text-on-surface-muted transition-state hover:text-on-surface touch:min-h-11"
        >
          <Icon name="folder_open" size={16} />
          {t("project.notesFolder", { folder })}
          <Icon name="chevron_right" size={16} />
        </button>
        <ActionButton icon="edit" onClick={() => notes.newNote(folder)}>
          {t("notes.new")}
        </ActionButton>
      </div>
      <FolderContents folder={folder} sort="updated" />
    </div>
  );
}
