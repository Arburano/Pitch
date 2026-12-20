import { Button, cn, Icon } from "@study/ui";
import type { TaskView } from "@study/workspace-module";
import { type ButtonHTMLAttributes, createContext, type ReactNode, useContext } from "react";
import { useI18n } from "../i18n";
import { dueLabel } from "./format";
import { isOverdue } from "./taskList";
import { useTimerActions } from "./timerActions";

/** Картка помилки: причина й «Повторити»; решта екрана лишається доступною. */
export function ErrorCard({
  title,
  message,
  onRetry,
}: {
  title: string;
  message?: string;
  onRetry(): void;
}) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-surface p-4">
      <p className="t-title">{title}</p>
      {message && <p className="t-body break-words text-on-surface-variant">{message}</p>}
      <Button variant="secondary" icon="refresh" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </div>
  );
}

const ACTION_TONES = {
  accent: "bg-accent text-on-accent font-semibold hover:brightness-110",
  secondary: "bg-surface-high text-on-surface hover:bg-surface-highest",
  dark: "bg-bg text-on-surface hover:bg-surface-high",
  outline: "border border-outline-variant text-on-surface hover:bg-surface-high",
  danger: "bg-danger text-on-accent font-semibold hover:brightness-110",
} as const;

/** Кнопка-«пігулка» макета: акцентна (головна дія), сіра, темна або контурна. */
export function ActionButton({
  tone = "secondary",
  icon,
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: keyof typeof ACTION_TONES;
  icon?: string;
  size?: "md" | "lg";
}) {
  return (
    <button
      type={type}
      className={cn(
        "t-label inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap transition-state disabled:pointer-events-none disabled:opacity-50",
        size === "lg" ? "h-12 px-5" : "h-10 px-4 touch:h-11",
        ACTION_TONES[tone],
        className,
      )}
      {...rest}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

/** Порожній стан «скоро» / «нічого немає». */
export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: string;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-outline-variant px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-accent-container text-accent">
        <Icon name={icon} size={24} />
      </span>
      <p className="t-title">{title}</p>
      {text && <p className="t-body max-w-sm text-on-surface-variant">{text}</p>}
      {action}
    </div>
  );
}

/** Дія в тості (наприклад, «Скасувати» після видалення нотатки). */
export interface NoticeAction {
  label: string;
  run(): void;
  /** Скільки живе тост із дією, мс (типово 6 с). */
  ttl?: number;
}

/** Короткий статус знизу (з необов'язковою дією). `lifted` — над міні-панеллю таймера (compact). */
export function NoticeBar({
  text,
  action,
  raised,
  lifted,
}: {
  text: string | null;
  action?: NoticeAction | null;
  raised: boolean;
  lifted?: boolean;
}) {
  if (!text) return null;
  return (
    <output
      className={cn(
        "t-label fixed inset-x-4 z-30 mx-auto flex max-w-sm items-center gap-3 rounded-xl bg-surface-highest py-1.5 pr-1.5 pl-4 text-on-surface",
        action ? "justify-between" : "justify-center px-4 py-3 text-center",
        raised
          ? lifted
            ? "bottom-[calc(var(--shell-bottomnav-h)+var(--ws-minibar)+var(--s-12)+var(--s-8)+var(--safe-bottom))]"
            : "bottom-[calc(var(--shell-bottomnav-h)+var(--s-12)+var(--s-8)+var(--safe-bottom))]"
          : "bottom-[calc(var(--s-6)+var(--safe-bottom))]",
      )}
    >
      <span className="min-w-0 py-1.5">{text}</span>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className="t-label h-10 shrink-0 rounded-lg px-3 font-semibold text-accent transition-state hover:bg-surface-bright touch:h-11"
        >
          {action.label}
        </button>
      )}
    </output>
  );
}

/** Плаваюча кнопка «+» (зелений квадрат із заокругленням, як у макеті). `lifted` — над міні-панеллю таймера. */
export function Fab({
  label,
  onClick,
  raised,
  lifted,
  icon = "add",
}: {
  icon?: string;
  label: string;
  onClick(): void;
  raised: boolean;
  lifted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "fixed right-5 z-30 flex size-14 items-center justify-center rounded-xl bg-accent text-on-accent transition-state hover:brightness-110",
        raised
          ? lifted
            ? "bottom-[calc(var(--shell-bottomnav-h)+var(--ws-minibar)+var(--s-4)+var(--safe-bottom))]"
            : "bottom-[calc(var(--shell-bottomnav-h)+var(--s-6)+var(--safe-bottom))]"
          : "bottom-[calc(var(--s-6)+var(--safe-bottom))]",
      )}
    >
      <Icon name={icon} size={24} />
    </button>
  );
}

/** Знак агента: ромб у ромбі на акцентному колі. */
export function AgentMark({ ghost, small }: { ghost?: boolean; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        small ? "size-6" : "size-7",
        ghost ? "bg-accent-container text-accent" : "bg-accent text-on-accent",
      )}
    >
      <Icon name="diamond" size={small ? 16 : 18} />
    </span>
  );
}

/** Позначка пріоритету P1–P4 (монохромна). */
export function PriorityMark({ priority }: { priority: number }) {
  const { t } = useI18n();
  const p = Math.min(4, Math.max(1, priority));
  return (
    <span
      className={cn("pk", p === 1 ? "pk-1" : p === 2 ? "pk-2" : p === 3 ? "pk-3" : "pk-4")}
      title={t(`prio.hint.${p}` as "prio.hint.1")}
    >
      P{p}
    </span>
  );
}

/** Круглий чекбокс задачі: контур (червоний, якщо прострочено) або залитий акцентом. */
export function TaskCheck({
  done,
  overdue,
  label,
  onClick,
  square,
}: {
  done: boolean;
  overdue?: boolean;
  label: string;
  onClick(): void;
  square?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: круглий чекбокс із макета; стан через aria-checked
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="-m-2.5 flex size-11 shrink-0 items-center justify-center rounded-full"
    >
      <span
        className={cn(
          "flex size-6 items-center justify-center border-2 transition-state",
          square ? "rounded-md" : "rounded-full",
          done
            ? "border-accent bg-accent text-on-accent"
            : overdue
              ? "border-danger"
              : "border-outline hover:border-on-surface-variant",
        )}
      >
        {done && <Icon name="check" size={16} />}
      </span>
    </button>
  );
}

/** Чип проєкту під назвою задачі. */
export function ProjectChip({ name }: { name: string }) {
  return (
    <span className="t-caption inline-flex h-5 max-w-40 items-center truncate rounded-full bg-surface-high px-2 text-on-surface-variant">
      {name}
    </span>
  );
}

export function SectionTitle({
  title,
  count,
  danger,
  action,
  className,
}: {
  title: ReactNode;
  count?: number;
  danger?: boolean;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 pt-5 pb-1.5", className)}>
      <h2 className={cn("t-section", danger ? "text-danger" : "text-on-surface-muted")}>{title}</h2>
      {action ??
        (count !== undefined && <span className="t-meta text-on-surface-muted">{count}</span>)}
    </div>
  );
}

export interface TaskActions {
  /** Відкрити задачу (шторка або панель). */
  open(id: string): void;
  /** Відмітити виконаною / повернути. */
  toggle(task: TaskView): void;
  /**
   * Швидке додавання (необов'язково — з проєктом за замовчуванням; `planDate` — задача одразу
   * в план цього дня, FAB «План дня»).
   */
  quick(projectId?: string, opts?: { planDate?: string }): void;
}

export const TaskActionsContext = createContext<TaskActions>({
  open: () => {},
  toggle: () => {},
  quick: () => {},
});
export const useTaskActions = () => useContext(TaskActionsContext);

/**
 * Рядок задачі. `variant="today"`: чип проєкту, справа P і час/дата.
 * `variant="project"`: під назвою дата, дзвінок, повтор, чекліст; справа P.
 */
export function TaskRow({
  task,
  today,
  projectName,
  variant,
  selected,
  onOpen,
  subtasks,
  order,
  rowProps,
  dimmed,
}: {
  task: TaskView;
  today: string;
  projectName?: string;
  variant: "today" | "project";
  selected?: boolean;
  onOpen?: (id: string) => void;
  /** Лічильник підзадач `n/m` (рядок проєкту). */
  subtasks?: { done: number; total: number } | undefined;
  /** Керування ручним порядком (ручка, ↑↓) — справа в рядку. */
  order?: ReactNode;
  /** Атрибути `<li>` (data-id для перетягування). */
  rowProps?: Record<`data-${string}`, string>;
  /** Рядок перетягують — напівпрозорий. */
  dimmed?: boolean;
}) {
  const { t, locale } = useI18n();
  const actions = useTaskActions();
  const timer = useTimerActions();
  const done = task.status === "done";
  const timing = timer.current?.entry.taskId === task.id;
  const overdue = isOverdue(task, today);
  const open = () => (onOpen ?? actions.open)(task.id);
  const due = task.dueLocalDate
    ? variant === "today" && task.dueLocalDate === today
      ? (task.dueLocalTime ?? null)
      : dueLabel(task.dueLocalDate, task.dueLocalTime, today, locale, t)
    : null;
  const checked = task.checklist.filter((c) => c.done).length;
  const icons = (
    <>
      {task.reminders.length > 0 && (
        <span role="img" aria-label={t("row.reminder")} className="inline-flex">
          <Icon name="notifications" size={16} />
        </span>
      )}
      {task.repeatRule && (
        <span role="img" aria-label={t("row.repeat")} className="inline-flex">
          <Icon name="repeat" size={16} />
        </span>
      )}
    </>
  );
  return (
    <li
      {...rowProps}
      className={cn(
        "group flex min-h-14 items-start gap-3.5 rounded-xl py-2.5 pl-3 transition-state hover:bg-surface",
        timing || !done || order ? "pr-1" : "pr-3",
        selected && "ring-accent bg-surface",
        dimmed && "opacity-50",
      )}
    >
      <span className="pt-0.5">
        <TaskCheck
          done={done}
          overdue={overdue}
          label={t(done ? "row.reopen" : "row.complete", { title: task.title })}
          onClick={() => actions.toggle(task)}
        />
      </span>
      <button
        type="button"
        onClick={open}
        aria-current={selected ? "true" : undefined}
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              "t-task truncate",
              done && "text-on-surface-muted line-through decoration-surface-bright",
            )}
          >
            {task.title}
          </span>
          {variant === "today" ? (
            (projectName || icons) && (
              <span className="flex items-center gap-2 text-on-surface-muted">
                {projectName && <ProjectChip name={projectName} />}
                {icons}
              </span>
            )
          ) : (
            <span className="t-meta flex items-center gap-2 whitespace-nowrap text-on-surface-muted">
              <span
                className={cn(
                  "tabular-nums",
                  overdue ? "text-danger" : due ? "text-on-surface-variant" : "font-normal",
                )}
              >
                {due ?? t("date.none")}
              </span>
              {icons}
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
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
          {(task.priority < 4 || variant === "project") && (
            <PriorityMark priority={task.priority} />
          )}
          {variant === "today" && due && (
            <span
              className={cn(
                "t-meta tabular-nums",
                overdue ? "text-danger" : "text-on-surface-variant",
              )}
            >
              {due}
            </span>
          )}
        </span>
      </button>
      {(timing || !done) && !order && (
        <button
          type="button"
          onClick={() => (timing ? timer.open() : timer.start({ taskId: task.id }))}
          aria-label={timing ? t("timer.runningTask") : t("timer.forTask", { title: task.title })}
          title={timing ? t("timer.runningTask") : t("timer.button")}
          className={cn(
            "-my-1.5 flex size-9 shrink-0 items-center justify-center rounded-full transition-state touch:size-11",
            timing
              ? "bg-accent-container text-accent"
              : "text-on-surface-muted opacity-0 group-hover:opacity-100 hover:bg-surface-high hover:text-on-surface focus-visible:opacity-100 touch:opacity-100",
          )}
        >
          <Icon name="timer" size={18} filled={timing} />
        </button>
      )}
      {order}
    </li>
  );
}

/** Список рядків задач. */
export function TaskList({ children }: { children: ReactNode }) {
  return <ul className="-mx-3 flex flex-col">{children}</ul>;
}
