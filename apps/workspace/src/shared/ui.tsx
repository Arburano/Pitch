import { Button, cn, Icon } from "@study/ui";
import type { TaskView } from "@study/workspace-module";
import { type ButtonHTMLAttributes, createContext, type ReactNode, useContext } from "react";
import { useI18n } from "../i18n";
import { dueLabel } from "./format";
import { SparkGlyph } from "./Spark";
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
  /** На бульбашці й картці Іскри. */
  quiet: "bg-say-quiet text-on-surface font-semibold hover:brightness-125",
  danger: "bg-danger text-(--c-on-danger) font-semibold hover:brightness-110",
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
            ? "bottom-[calc(var(--shell-bottomnav-h)+var(--ws-minibar)+var(--s-3)+var(--safe-bottom))]"
            : "bottom-[calc(var(--shell-bottomnav-h)+var(--ws-float)+var(--safe-bottom))]"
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

/** Кругла «+» у шапці телефона: головна дія екрана без плаваючої кнопки. */
export function HeaderAdd({
  label,
  onClick,
  icon = "add",
}: {
  label: string;
  onClick(): void;
  icon?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface transition-state hover:bg-surface-highest"
    >
      <Icon name={icon} size={24} />
    </button>
  );
}

/** Вибраний варіант у шторках і формах: нічно-синій, основна дія лишається єдиною яскравою. */
export const choiceTone = (selected: boolean, rest = "bg-surface text-on-surface-variant") =>
  selected ? "bg-choice text-on-surface" : cn(rest, "hover:text-on-surface");

/** Перемикач «Список / Дошка», P1–P4: сегменти однієї доріжки, вибрано один. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  block,
  onPage,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(v: NoInfer<T>): void;
  /** На всю ширину, сегменти однакові. */
  block?: boolean;
  /** Просто на екрані, а не в шторці чи картці: доріжка світліша за чорний фон. */
  onPage?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "gap-1 rounded-3xl p-1",
        onPage ? "bg-surface" : "bg-bg",
        block ? "grid auto-cols-fr grid-flow-col" : "inline-flex",
        className,
      )}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "t-label h-9 min-w-0 truncate rounded-full px-3.5 transition-state touch:h-11",
            block && "px-2",
            choiceTone(o.value === value, "text-on-surface-variant"),
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Фільтр-«пігулки»: один вибраний із кількох. */
export function Pills<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(v: T): void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "t-label h-10 rounded-full px-4 transition-state touch:h-11",
            o.value === value
              ? "bg-surface-high text-on-surface"
              : "bg-surface text-on-surface-variant hover:text-on-surface",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Більше поділок — суцільна смуга: окремі вже не порахувати оком. */
const MAX_SEGMENTS = 30;

/** Прогрес поділками: одна поділка — одна задача. */
export function Segments({
  done,
  total,
  label,
  className,
}: {
  done: number;
  total: number;
  label: string;
  className?: string;
}) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn("flex h-(--ws-seg-h) gap-0.75", className)}
    >
      {total > MAX_SEGMENTS ? (
        <span className="h-full flex-1 overflow-hidden rounded-full bg-segment">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </span>
      ) : (
        Array.from({ length: Math.max(1, total) }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: однакові поділки
            key={i}
            className={cn("h-full flex-1 rounded-full", i < done ? "bg-accent" : "bg-segment")}
          />
        ))
      )}
    </span>
  );
}

/** Знак агента в рядку: силует Іскри (жива Іскра — `LiveSpark`, вона на екрані одна). */
export function AgentMark({ size = 20 }: { size?: number }) {
  return <SparkGlyph size={size} className="text-accent" />;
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
    <div className={cn("flex items-baseline justify-between gap-3 pt-5 pb-0.5", className)}>
      <h2 className={cn("t-section", danger ? "text-danger" : "text-on-surface")}>{title}</h2>
      {action ??
        (count !== undefined && (
          <span className="t-body text-on-surface-muted tabular-nums">{count}</span>
        ))}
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
 * Рядок задачі. `variant="today"`: проєкт під назвою, справа час/дата і P.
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
        order ? "pr-1" : timing ? "pr-1" : "pr-1 touch:pr-3",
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
              <span className="t-label flex items-center gap-2 font-normal text-on-surface-muted">
                {projectName && <span className="truncate">{projectName}</span>}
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
        <span className="flex shrink-0 flex-col items-end pt-0.5">
          {variant === "today" && due && (
            <span
              className={cn(
                "t-label font-normal tabular-nums",
                overdue ? "text-danger" : "text-on-surface-variant",
              )}
            >
              {due}
            </span>
          )}
          {(task.priority < 4 || variant === "project") && (
            <span
              title={t(`prio.hint.${Math.min(4, Math.max(1, task.priority))}` as "prio.hint.1")}
              className={cn(
                "t-meta tabular-nums",
                task.priority <= 1 && !done
                  ? "font-semibold text-on-surface"
                  : "font-normal text-on-surface-muted",
              )}
            >
              P{task.priority}
            </span>
          )}
        </span>
      </button>
      {done && !timing && !order && <span className="w-9 shrink-0 touch:hidden" />}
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
              : // На дотик таймер — у шторці задачі: іконка в кожному рядку лише шумить.
                "text-on-surface-muted opacity-0 group-hover:opacity-100 hover:bg-surface-high hover:text-on-surface focus-visible:opacity-100 touch:hidden",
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
