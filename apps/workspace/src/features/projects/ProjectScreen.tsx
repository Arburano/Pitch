import type { NoteSummary } from "@study/notes-module";
import {
  cn,
  Icon,
  IconButton,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import {
  type Project,
  type ProjectWithStats,
  startOfWeek,
  type TaskView,
} from "@study/workspace-module";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { projectIcon, reorderTarget, subtaskCounts, topLevel } from "../../shared/board";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dateFieldLabel, dueLabel, todayLocal } from "../../shared/format";
import { MenuButton, useNotesActions } from "../../shared/notes";
import { useProjectActions } from "../../shared/projectActions";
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
import { formatDuration } from "../../shared/timer";
import { useTimerActions } from "../../shared/timerActions";
import {
  ActionButton,
  Empty,
  ErrorCard,
  HeaderAdd,
  PriorityMark,
  TaskList,
  TaskRow,
  useTaskActions,
} from "../../shared/ui";
import { FolderContents } from "../notes/FolderContents";
import { TaskEditor } from "../task/TaskEditor";
import { dropIndex, startPointerDrag } from "./drag";
import { ProjectBoard } from "./ProjectBoard";
import { TimeLog } from "./TimeLog";

type Tab = "tasks" | "notes" | "log";
type View = "list" | "board";

/** Вигляд задач (список / дошка) запам'ятовується на пристрої. */
const VIEW_KEY = "workspace.project.view";
const savedView = (): View =>
  globalThis.localStorage?.getItem(VIEW_KEY) === "board" ? "board" : "list";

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
  const projectActions = useProjectActions();
  const { mutate } = useWorkspace();
  const today = todayLocal();
  const expanded = layout === "expanded";
  const project = useCommand<ProjectWithStats>("ws.project.get", { id: projectId });
  const tasks = useCommand<TaskView[]>("ws.task.list", { projectId, sort: "due" });
  const week = useCommand<{ totalMs: number }>("ws.timer.list", {
    projectId,
    from: startOfWeek(today),
    to: today,
    limit: 1,
  });
  const total = useCommand<{ totalMs: number }>("ws.timer.list", { projectId, limit: 1 });
  const [tab, setTab] = useState<Tab>("tasks");
  const [view, setViewState] = useState<View>(savedView);
  const setView = (v: View) => {
    globalThis.localStorage?.setItem(VIEW_KEY, v);
    setViewState(v);
  };
  const board = view === "board";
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

  const roots = tasks.data ? topLevel(tasks.data) : [];
  const subs = tasks.data ? subtaskCounts(tasks.data) : new Map();
  const shown = sortTasks(
    roots.filter((x) => matchesFilter(x, filter, today)),
    sort,
    locale,
  );
  // Новий проєкт відкривається згори (картка могла бути внизу прокрученого списку).
  useEffect(() => {
    globalThis.scrollTo?.(0, 0);
  }, []);
  // На ПК одразу показуємо першу задачу в панелі (D2); дошка займає всю ширину — без панелі.
  useEffect(() => {
    if (!expanded || !tasks.data || board) return;
    if (selected && tasks.data.some((x) => x.id === selected && !x.isDeleted)) return;
    setSelected(shown[0]?.id ?? null);
  }, [expanded, tasks.data, selected, shown[0]?.id, board]);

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
  const counts = tasks.data ? filterCounts(roots, today) : null;
  const pct = p?.counts.total ? Math.round((p.counts.done / p.counts.total) * 100) : 0;
  const openTask = (id: string) => (expanded && !board ? setSelected(id) : actions.open(id));
  const late = p?.dueDate != null && p.dueDate < today && p.status !== "done";
  const next = p?.nextTask ?? null;
  const reorder = async (id: string, index: number) => {
    const target = reorderTarget(
      shown.map((x) => x.id),
      id,
      index,
    );
    if (!target) return;
    try {
      await mutate("ws.task.reorder", { id, ...target });
    } catch (e) {
      console.error("workspace: reordering the task failed", e);
      onNotice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("order.error", { message: errorMessage(e) }),
        0,
      );
    }
  };

  const stat = (label: string, value: ReactNode, danger?: boolean) => (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="t-meta font-normal text-on-surface-muted">{label}</dt>
      <dd className={cn("t-label truncate tabular-nums", danger && "text-danger")}>{value}</dd>
    </div>
  );
  const head = (
    <div className="flex flex-col gap-3.5">
      {p ? (
        (p.goal || p.status !== "active" || p.dueDate) && (
          <div className="flex flex-col gap-2">
            {p.goal && <p className="t-task font-normal text-on-surface-variant">{p.goal}</p>}
            {(p.status !== "active" || p.dueDate) && (
              <p className="t-meta flex flex-wrap items-center gap-2">
                {p.status !== "active" && (
                  <span className="inline-flex h-6 items-center rounded-full bg-surface-high px-2.5 text-on-surface-variant">
                    {t(`pstatus.${p.status}`)}
                  </span>
                )}
                {p.dueDate && (
                  <span
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-full px-2.5",
                      late ? "bg-surface-high text-danger" : "bg-surface-high text-on-surface",
                    )}
                  >
                    <Icon name="flag" size={16} />
                    {t(late ? "projects.deadlineOverdue" : "projects.deadline", {
                      date: dateFieldLabel(p.dueDate, today, locale, t),
                    })}
                  </span>
                )}
              </p>
            )}
          </div>
        )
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
      {p && (
        <dl
          className={cn(
            "grid gap-x-4 gap-y-2.5 rounded-xl bg-surface px-4 py-3",
            expanded ? "grid-cols-5" : "grid-cols-2",
          )}
        >
          {stat(t("project.statOpen"), p.counts.open)}
          {stat(t("project.statOverdue"), p.counts.overdue, p.counts.overdue > 0)}
          {stat(
            t("project.statWeek"),
            week.data ? formatDuration(week.data.totalMs, t) : t("project.statNone"),
          )}
          {stat(
            t("project.statTotal"),
            total.data ? formatDuration(total.data.totalMs, t) : t("project.statNone"),
          )}
          <div className={cn("min-w-0", !expanded && "col-span-2")}>
            {stat(
              t("project.statNext"),
              next?.dueLocalDate
                ? `${dueLabel(next.dueLocalDate, next.dueLocalTime, today, locale, t)} · ${next.title}`
                : t("project.statNone"),
              next !== null && next.dueLocalDate !== null && next.dueLocalDate < today,
            )}
          </div>
        </dl>
      )}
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
  } else if (board) {
    content = (
      <div className="flex flex-col gap-3">
        <ViewToggle view={view} onChange={setView} />
        {roots.length === 0 ? (
          <Empty icon="task_alt" title={t("project.empty")} />
        ) : (
          <ProjectBoard
            tasks={roots}
            all={tasks.data}
            today={today}
            onOpen={openTask}
            onNotice={onNotice}
          />
        )}
      </div>
    );
  } else {
    const manual = sort === "manual";
    const row = (task: TaskView, i = -1, dimmed = false) => (
      <TaskRow
        key={task.id}
        dimmed={dimmed}
        task={task}
        today={today}
        variant="project"
        selected={expanded && task.id === selected}
        onOpen={openTask}
        subtasks={subs.get(task.id)}
        rowProps={{ "data-id": task.id }}
        order={
          manual && i >= 0 ? (
            <OrderControls
              task={task}
              first={i === 0}
              last={i === shown.length - 1}
              onMove={(to) => reorder(task.id, to)}
              index={i}
            />
          ) : undefined
        }
      />
    );
    content = (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ViewToggle view={view} onChange={setView} />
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
        {roots.length === 0 ? (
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
              <TaskList>{g.tasks.map((x) => row(x))}</TaskList>
            </section>
          ))
        ) : manual ? (
          <ManualList onDrop={reorder}>
            {(dragging) => shown.map((x, i) => row(x, i, dragging === x.id))}
          </ManualList>
        ) : (
          <TaskList>{shown.map((x) => row(x))}</TaskList>
        )}
      </div>
    );
  }

  const primary =
    layout === "compact-landscape" ? (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-6">
        <div className="sticky top-4">{head}</div>
        <div>{content}</div>
      </div>
    ) : (
      <div className="flex flex-col gap-4 pb-4">
        {head}
        {content}
      </div>
    );

  const menu = (
    <MenuButton
      label={t("project.menu")}
      items={[
        { icon: "edit", label: t("project.edit"), onSelect: () => projectActions.edit(projectId) },
        {
          icon: "delete",
          label: t("project.delete"),
          danger: true,
          onSelect: () => projectActions.edit(projectId, { remove: true }),
        },
      ]}
    />
  );
  return (
    <ScreenShell
      header={{
        title: p ? (
          <span className="flex min-w-0 items-center gap-2.5">
            {p.icon && (
              <span className="inline-flex shrink-0 text-on-surface-variant">
                <Icon name={projectIcon(p.icon)} size={expanded ? 24 : 20} />
              </span>
            )}
            <span className="truncate">{p.name}</span>
          </span>
        ) : (
          "…"
        ),
        back: expanded ? undefined : <BackButton />,
        actions: expanded ? (
          <>
            <ActionButton icon="timer" onClick={() => timer.start({ projectId })}>
              {t("timer.button")}
            </ActionButton>
            <ActionButton tone="accent" icon="add" onClick={() => actions.quick(projectId)}>
              {t("project.addTask")}
            </ActionButton>
            {menu}
          </>
        ) : (
          <>
            <IconButton
              icon="timer"
              label={t("timer.startTitle")}
              onClick={() => timer.start({ projectId })}
              className="rounded-full"
            />
            {menu}
            <HeaderAdd label={t("today.newTask")} onClick={() => actions.quick(projectId)} />
          </>
        ),
      }}
      primary={primary}
      tertiary={
        expanded && tab === "tasks" && !board ? (
          selected ? (
            <div className="max-h-[calc(100dvh-var(--shell-topbar-h)-var(--s-12))] overflow-y-auto rounded-2xl border border-outline-variant bg-surface-low">
              <TaskEditor
                key={selected}
                taskId={selected}
                variant="panel"
                onDone={(text) => onNotice(text, 0)}
                onClose={() => setSelected(null)}
                onOpenTask={setSelected}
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

function ViewToggle({ view, onChange }: { view: View; onChange(v: View): void }) {
  const { t } = useI18n();
  return (
    <SegmentedControl
      className="self-start"
      label={t("project.view")}
      value={view}
      onChange={onChange}
      options={[
        { value: "list", label: t("project.viewList") },
        { value: "board", label: t("project.viewBoard") },
      ]}
    />
  );
}

/**
 * Список у ручному порядку: миша — тягнути за ручку (лінія показує, куди ляже рядок);
 * дотик і клавіатура — кнопки ↑↓ у рядку. Порядок пишеться через `ws.task.reorder`.
 */
function ManualList({
  onDrop,
  children,
}: {
  onDrop(id: string, index: number): void;
  children: (dragging: string | null) => ReactNode;
}) {
  const box = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; top: number } | null>(null);
  /** Де лінія вставки: верх рядка, перед яким ляже задача, або низ останнього. */
  const lineAt = (id: string, y: number) => {
    const el = box.current;
    if (!el) return 0;
    const rows = [...el.querySelectorAll<HTMLElement>("[data-id]")].filter(
      (r) => r.dataset.id !== id,
    );
    const i = dropIndex(el, id, y);
    const top = el.getBoundingClientRect().top;
    const row = rows[i];
    if (row) return row.getBoundingClientRect().top - top;
    const lastRow = rows.at(-1);
    return lastRow ? lastRow.getBoundingClientRect().bottom - top : 0;
  };
  return (
    <ul
      ref={box}
      className="relative -mx-3 flex flex-col"
      onPointerDown={(e) => {
        const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-drag]");
        const id = handle?.dataset.drag;
        if (!id) return;
        startPointerDrag(e, {
          onStart: () => setDrag({ id, top: lineAt(id, e.clientY) }),
          onMove: (_x, y) => setDrag({ id, top: lineAt(id, y) }),
          onDrop: (_x, y) => {
            setDrag(null);
            onDrop(id, dropIndex(box.current, id, y));
          },
          onCancel: () => setDrag(null),
        });
      }}
    >
      {children(drag?.id ?? null)}
      {drag && (
        <li
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 -mt-px h-0.5 rounded-full bg-accent"
          style={{ top: drag.top }}
        />
      )}
    </ul>
  );
}

function OrderControls({
  task,
  index,
  first,
  last,
  onMove,
}: {
  task: TaskView;
  index: number;
  first: boolean;
  last: boolean;
  onMove(index: number): void;
}) {
  const { t } = useI18n();
  const btn =
    "flex size-8 items-center justify-center rounded-full text-on-surface-muted transition-state hover:bg-surface-high hover:text-on-surface disabled:opacity-30 touch:size-11";
  return (
    <span className="-my-1 flex shrink-0 items-center">
      <button
        type="button"
        disabled={first}
        onClick={() => onMove(index - 1)}
        aria-label={t("order.up", { title: task.title })}
        title={t("order.up", { title: task.title })}
        className={btn}
      >
        <Icon name="arrow_upward" size={18} />
      </button>
      <button
        type="button"
        disabled={last}
        onClick={() => onMove(index + 1)}
        aria-label={t("order.down", { title: task.title })}
        title={t("order.down", { title: task.title })}
        className={btn}
      >
        <Icon name="arrow_downward" size={18} />
      </button>
      <span
        data-drag={task.id}
        role="img"
        aria-label={t("order.drag", { title: task.title })}
        title={t("order.drag", { title: task.title })}
        className="flex size-8 cursor-grab items-center justify-center text-on-surface-muted touch:hidden"
      >
        <Icon name="drag_indicator" size={18} />
      </span>
    </span>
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
