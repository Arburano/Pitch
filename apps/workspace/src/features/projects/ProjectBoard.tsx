import { cn, Icon, useLayoutClass } from "@study/ui";
import type { TaskView } from "@study/workspace-module";
import { useState } from "react";
import { useI18n } from "../../i18n";
import {
  BOARD_COLUMNS,
  type BoardColumn,
  boardColumn,
  boardColumns,
  boardMove,
  subtaskCounts,
} from "../../shared/board";
import { errorMessage, ReadOnlyError, useWorkspace } from "../../shared/data";
import { dueLabel } from "../../shared/format";
import { MenuButton } from "../../shared/notes";
import { isOverdue } from "../../shared/taskList";
import { useTimerActions } from "../../shared/timerActions";
import { PriorityMark, TaskCheck, useTaskActions } from "../../shared/ui";
import { startPointerDrag } from "./drag";

const COLUMN_ICONS: Record<BoardColumn, string> = {
  now: "play_circle",
  next: "arrow_forward",
  later: "schedule",
  done: "task_alt",
};

/**
 * Дошка проєкту: Зараз · Далі · Згодом · Готово. Миша — перетягнути картку в колонку;
 * дотик і клавіатура — «⋯ → Перемістити в…». «Далі» й «Згодом» — обидві статус todo, тож
 * між ними картка не переноситься вручну: її колонку визначають термін (≤ 7 днів) і P1.
 */
export function ProjectBoard({
  tasks,
  all,
  today,
  onOpen,
  onNotice,
}: {
  /** Задачі верхнього рівня. */
  tasks: TaskView[];
  /** Усі задачі проєкту (для лічильників підзадач). */
  all: TaskView[];
  today: string;
  onOpen(id: string): void;
  onNotice(text: string, delay?: number): void;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { mutate } = useWorkspace();
  const cols = boardColumns(tasks, today);
  const subs = subtaskCounts(all);
  const [drag, setDrag] = useState<{ id: string; over: BoardColumn | null } | null>(null);

  const move = async (task: TaskView, to: BoardColumn) => {
    const plan = boardMove(task, to);
    const label = t(`board.${to}`);
    if (!plan) {
      if (boardColumn(task, today) !== to) onNotice(t("board.hint"), 0);
      return;
    }
    try {
      if (plan.reopen) await mutate("ws.task.reopen", { id: task.id });
      if (plan.status) await mutate("ws.task.update", { id: task.id, status: plan.status });
      if (plan.complete) await mutate("ws.task.complete", { id: task.id });
      const landed = boardColumn(
        { ...task, status: plan.complete ? "done" : (plan.status ?? "todo") },
        today,
      );
      const moved = t("board.moved", { col: landed ? t(`board.${landed}`) : label });
      onNotice(landed === to ? moved : `${moved} · ${t("board.hint")}`, 0);
    } catch (e) {
      console.error("workspace: moving the task on the board failed", e);
      onNotice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("task.error", { message: errorMessage(e) }),
        0,
      );
    }
  };

  const colAt = (x: number, y: number): BoardColumn | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-col]");
    return (el?.dataset.col as BoardColumn | undefined) ?? null;
  };

  return (
    <section
      aria-label={t("board.label")}
      className={cn(
        "grid items-start gap-3",
        layout === "expanded"
          ? "grid-cols-4"
          : "-mx-4 snap-x snap-mandatory auto-cols-[minmax(var(--inspector-w),82%)] grid-flow-col overflow-x-auto px-4 pb-2 [scrollbar-width:none]",
        layout === "compact-landscape" && "auto-cols-[minmax(0,var(--inspector-w))]",
      )}
    >
      {BOARD_COLUMNS.map((c) => {
        const over = drag?.over === c;
        return (
          <div
            key={c}
            data-col={c}
            className={cn(
              "flex min-h-40 snap-start flex-col gap-2 rounded-2xl bg-surface-low p-2.5 transition-state",
              over && "bg-surface ring-accent",
            )}
          >
            <h2 className="t-section flex items-center gap-2 px-1.5 pt-1 pb-1 text-on-surface-variant">
              <Icon name={COLUMN_ICONS[c]} size={16} />
              {t(`board.${c}`)}
              <span className="font-medium tracking-normal text-on-surface-muted normal-case">
                {cols[c].length}
              </span>
            </h2>
            {cols[c].length === 0 ? (
              <p className="t-meta rounded-xl border border-dashed border-outline-variant px-3 py-6 text-center text-on-surface-muted">
                {t("board.empty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cols[c].map((task) => (
                  <BoardCard
                    key={task.id}
                    task={task}
                    column={c}
                    today={today}
                    subtasks={subs.get(task.id)}
                    dragging={drag?.id === task.id}
                    onOpen={onOpen}
                    onMove={(to) => move(task, to)}
                    onDragStart={(e) =>
                      startPointerDrag(e, {
                        onStart: () => setDrag({ id: task.id, over: c }),
                        onMove: (x, y) => setDrag({ id: task.id, over: colAt(x, y) }),
                        onDrop: (x, y) => {
                          setDrag(null);
                          const to = colAt(x, y);
                          if (to && to !== c) void move(task, to);
                        },
                        onCancel: () => setDrag(null),
                      })
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

function BoardCard({
  task,
  column,
  today,
  subtasks,
  dragging,
  onOpen,
  onMove,
  onDragStart,
}: {
  task: TaskView;
  column: BoardColumn;
  today: string;
  subtasks: { done: number; total: number } | undefined;
  dragging: boolean;
  onOpen(id: string): void;
  onMove(to: BoardColumn): void;
  onDragStart(e: React.PointerEvent): void;
}) {
  const { t, locale } = useI18n();
  const actions = useTaskActions();
  const timer = useTimerActions();
  const done = task.status === "done";
  const timing = timer.current?.entry.taskId === task.id;
  const overdue = isOverdue(task, today);
  const checked = task.checklist.filter((x) => x.done).length;
  const targets = BOARD_COLUMNS.filter((x) => x !== column && boardMove(task, x) !== null);
  return (
    <li
      data-task={task.id}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button:not([data-card]),[role=menu]")) return;
        onDragStart(e);
      }}
      className={cn(
        "group flex flex-col gap-2 rounded-xl bg-surface p-3 transition-state hover:bg-surface-high",
        dragging && "opacity-50",
      )}
    >
      <div className="flex items-start gap-2.5">
        <TaskCheck
          done={done}
          overdue={overdue}
          label={t(done ? "row.reopen" : "row.complete", { title: task.title })}
          onClick={() => actions.toggle(task)}
        />
        <button
          type="button"
          data-card
          onClick={() => onOpen(task.id)}
          className={cn(
            "t-task min-w-0 flex-1 cursor-pointer text-left break-words",
            done && "text-on-surface-muted line-through decoration-surface-bright",
          )}
        >
          {task.title}
        </button>
        <span className="-my-1 -mr-1 shrink-0">
          <MenuButton
            label={t("board.moveToFor", { title: task.title })}
            icon="more_horiz"
            items={targets.map((x) => ({
              icon: COLUMN_ICONS[x],
              label: t(`board.${x}`),
              onSelect: () => onMove(x),
            }))}
          />
        </span>
      </div>
      <div className="t-meta flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-8 text-on-surface-muted">
        <PriorityMark priority={task.priority} />
        {task.dueLocalDate && (
          <span className={cn("tabular-nums", overdue ? "text-danger" : "text-on-surface-variant")}>
            {dueLabel(task.dueLocalDate, task.dueLocalTime, today, locale, t)}
          </span>
        )}
        {task.checklist.length > 0 && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Icon name="check_box" size={16} />
            <span className="sr-only">{t("row.checklist")}</span>
            {checked}/{task.checklist.length}
          </span>
        )}
        {subtasks && subtasks.total > 0 && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Icon name="account_tree" size={16} />
            <span className="sr-only">{t("row.subtasks")}</span>
            {subtasks.done}/{subtasks.total}
          </span>
        )}
        {(timing || !done) && (
          <button
            type="button"
            onClick={() => (timing ? timer.open() : timer.start({ taskId: task.id }))}
            aria-label={timing ? t("timer.runningTask") : t("timer.forTask", { title: task.title })}
            title={timing ? t("timer.runningTask") : t("timer.button")}
            className={cn(
              "ml-auto flex size-8 items-center justify-center rounded-full transition-state touch:size-11",
              timing
                ? "bg-accent-container text-accent"
                : "text-on-surface-muted hover:bg-surface-highest hover:text-on-surface",
            )}
          >
            <Icon name="timer" size={18} filled={timing} />
          </button>
        )}
      </div>
    </li>
  );
}
