import type { NoteSummary } from "@study/notes-module";
import { cn, Icon, IconButton, Skeleton } from "@study/ui";
import {
  type EstimateSuggestion,
  type Project,
  type ProjectWithStats,
  REMINDER_PRESETS,
  type TaskView,
  WEEKDAYS,
  type Weekday,
  WorkspaceError,
} from "@study/workspace-module";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { goNotes } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { EstimateField } from "../../shared/EstimateField";
import {
  dateFieldLabel,
  type RepeatPreset,
  reminderLabel,
  repeatPreset,
  ruleWeekdays,
  todayLocal,
  weekdayName,
  weeklyRule,
} from "../../shared/format";
import { NotePicker } from "../../shared/notes";
import { customReminder, REMINDER_UNITS, type ReminderUnit } from "../../shared/reminderInput";
import { draftFromTask, savePlan, type TaskDraft } from "../../shared/taskForm";
import { formatMinutes } from "../../shared/timer";
import { useTimerActions } from "../../shared/timerActions";
import { ActionButton, AgentMark, ErrorCard, TaskCheck, useTaskActions } from "../../shared/ui";
import { SubtasksChoice } from "./SubtasksConfirm";

/**
 * Повна картка задачі (макет 5/5б, D2): назва з чекбоксом, проєкт і статус, пріоритет P1–P4,
 * дата й час, нагадування (множинний вибір + своє), повтор (+ свої дні тижня), чекліст,
 * нотатка, видалення. Зміни застосовуються «Зберегти»; «Скасувати» — закрити без змін.
 */
export function TaskEditor({
  taskId,
  variant,
  onDone,
  onClose,
  onOpenTask,
}: {
  taskId: string;
  variant: "sheet" | "panel";
  onDone(text: string): void;
  onClose(): void;
  /** Відкрити іншу задачу (підзадачу); типово — шторка задачі. */
  onOpenTask?: (id: string) => void;
}) {
  const { t } = useI18n();
  const task = useCommand<TaskView>("ws.task.get", { id: taskId }, { once: true });
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const failed = [task, projects].find((q) => q.status === "error");
  if (failed?.status === "error") {
    return (
      <div className="p-4">
        <ErrorCard title={t("task.notFound")} message={failed.message} onRetry={failed.retry} />
      </div>
    );
  }
  if (!task.data || !projects.data) {
    return (
      <div className="flex flex-col gap-4 p-4" aria-busy>
        <Skeleton className="h-16" />
        <Skeleton className="h-10" />
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  return (
    <TaskForm
      task={task.data}
      projects={projects.data}
      variant={variant}
      onDone={onDone}
      onClose={onClose}
      {...(onOpenTask ? { onOpenTask } : {})}
    />
  );
}

/**
 * Задача з пропозиції агента («Змінити»): та сама форма над чернеткою `ws.task.add`, без
 * таймера, статусу й видалення; «Зберегти» віддає чернетку викликачу (застосування — його справа).
 */
export function ProposalTaskEditor({
  input,
  onSubmit,
  onDone,
  onClose,
}: {
  input: Record<string, unknown>;
  onSubmit(draft: TaskDraft): Promise<void>;
  onDone(text: string): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  if (projects.status === "error") {
    return (
      <div className="p-4">
        <ErrorCard title={t("task.notFound")} message={projects.message} onRetry={projects.retry} />
      </div>
    );
  }
  if (!projects.data) {
    return (
      <div className="flex flex-col gap-4 p-4" aria-busy>
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  return (
    <TaskForm
      task={taskFromInput(input)}
      projects={projects.data}
      variant="sheet"
      onDone={onDone}
      onClose={onClose}
      onSubmitDraft={onSubmit}
    />
  );
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Вхід `ws.task.add` → вигляд задачі для форми (чернетка, ще не в базі). */
function taskFromInput(i: Record<string, unknown>): TaskView {
  const checklist = Array.isArray(i.checklist)
    ? i.checklist.map((c, n) =>
        typeof c === "string"
          ? { id: `draft-${n}`, text: c, done: false }
          : { id: `draft-${n}`, text: String((c as { text?: unknown }).text ?? ""), done: false },
      )
    : [];
  return {
    id: "draft",
    title: str(i.title) ?? "",
    projectId: str(i.projectId),
    parentId: str(i.parentId),
    noteMd: str(i.note),
    status: i.status === "doing" ? "doing" : "todo",
    priority: typeof i.priority === "number" ? i.priority : 4,
    dueLocalDate: str(i.dueDate),
    dueLocalTime: str(i.dueTime),
    repeatRule: str(i.repeat),
    estimateMin: typeof i.estimateMin === "number" ? i.estimateMin : null,
    reminders: Array.isArray(i.reminders) ? i.reminders.filter((m) => typeof m === "number") : [],
    checklist,
    links: Array.isArray(i.links) ? (i.links as TaskView["links"]) : [],
  } as unknown as TaskView;
}

/** Чернетка форми → вхід `ws.task.add` (для «Змінити» пропозицію). */
export function addInputOf(d: TaskDraft): Record<string, unknown> {
  return {
    title: d.title.trim(),
    projectId: d.projectId,
    priority: d.priority,
    ...(d.status === "doing" ? { status: "doing" } : {}),
    ...(d.dueDate ? { dueDate: d.dueDate } : {}),
    ...(d.dueDate && d.dueTime ? { dueTime: d.dueTime } : {}),
    ...(d.reminders.length ? { reminders: d.reminders } : {}),
    ...(d.repeat && d.dueDate ? { repeat: d.repeat } : {}),
    ...(d.estimateMin ? { estimateMin: d.estimateMin } : {}),
    ...(d.checklist.length
      ? { checklist: d.checklist.map((c) => ({ text: c.text, done: c.done })) }
      : {}),
    ...(d.note.trim() ? { note: d.note } : {}),
    ...(d.links.length ? { links: d.links } : {}),
  };
}

function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  const cls = "t-meta block pt-5 pb-2 font-normal text-on-surface-muted";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {children}
    </label>
  ) : (
    <h3 className={cls}>{children}</h3>
  );
}

/** Чип-перемикач (нагадування, повтор): вибраний — акцентний контейнер із галочкою. */
function ToggleChip({
  selected,
  onClick,
  children,
  icon,
  label,
}: {
  selected: boolean;
  onClick(): void;
  children: ReactNode;
  icon?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "t-label inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 font-medium whitespace-nowrap transition-state touch:h-11",
        selected
          ? "bg-accent-container text-accent"
          : "bg-surface-high text-on-surface hover:bg-surface-highest",
      )}
    >
      {(selected || icon) && <Icon name={selected ? "check" : (icon ?? "")} size={16} />}
      {children}
    </button>
  );
}

function TaskForm({
  task,
  projects,
  variant,
  onDone,
  onClose,
  onSubmitDraft,
  onOpenTask,
}: {
  task: TaskView;
  projects: ProjectWithStats[];
  variant: "sheet" | "panel";
  onDone(text: string): void;
  onClose(): void;
  /** Чернетка пропозиції: «Зберегти» віддає форму сюди замість ws.task.update. */
  onSubmitDraft?: (draft: TaskDraft) => Promise<void>;
  onOpenTask?: (id: string) => void;
}) {
  const isDraft = onSubmitDraft !== undefined;
  const taskActions = useTaskActions();
  const openTask = onOpenTask ?? taskActions.open;
  const { t, locale } = useI18n();
  const { mutate } = useWorkspace();
  const timer = useTimerActions();
  const timing = timer.current?.entry.taskId === task.id;
  const ids = useId();
  const today = todayLocal();
  const [draft, setDraft] = useState<TaskDraft>(() => draftFromTask(task));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [customRem, setCustomRem] = useState<{ amount: string; unit: ReminderUnit } | null>(null);
  const [customRepeat, setCustomRepeat] = useState(repeatPreset(task.repeatRule) === "custom");
  const [newItem, setNewItem] = useState("");
  /** Відкриті підзадачі при «Виконано» — спитати, чи завершити й їх. */
  const [askSubs, setAskSubs] = useState(false);
  const [newProject, setNewProject] = useState<string | null>(null);
  const subtasks = useCommand<TaskView[]>(
    "ws.task.list",
    { parentId: task.id, sort: "created" },
    { skip: isDraft },
  );
  const estimates = useCommand<EstimateSuggestion[]>("ws.task.estimates", {}, { skip: isDraft });
  const suggested = estimates.data?.find((x) => x.taskId === task.id);
  const openSubs = (subtasks.data ?? []).filter(
    (x) => x.status === "todo" || x.status === "doing",
  ).length;
  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<TaskDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const fail = (err: unknown) => {
    console.error("workspace: saving the task failed", err);
    setError(
      err instanceof ReadOnlyError
        ? t("readonly.error")
        : t("task.error", { message: errorMessage(err) }),
    );
    setBusy(false);
  };

  const save = async (e?: FormEvent, withSubtasks?: boolean) => {
    e?.preventDefault();
    if (busy || !draft.title.trim()) return;
    if (
      !isDraft &&
      withSubtasks === undefined &&
      openSubs > 0 &&
      draft.status === "done" &&
      task.status !== "done"
    ) {
      setAskSubs(true);
      return;
    }
    setAskSubs(false);
    setBusy(true);
    setError(null);
    try {
      if (onSubmitDraft) {
        await onSubmitDraft(draft);
        setBusy(false);
        onDone(t("agent.edit.applied"));
        return;
      }
      const plan = savePlan(task, draft);
      if (plan.status === "reopen") await mutate("ws.task.reopen", { id: task.id });
      if (plan.update) await mutate("ws.task.update", plan.update);
      if (plan.move) await mutate("ws.task.move", plan.move);
      if (plan.status === "complete") {
        await mutate("ws.task.complete", { id: task.id, withSubtasks: withSubtasks ?? false });
      }
      setBusy(false);
      onDone(plan.status === "complete" ? t("task.completed") : t("task.saved"));
    } catch (err) {
      fail(err);
    }
  };

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await mutate("ws.task.delete", { id: task.id });
      onDone(t("task.deleted"));
    } catch (err) {
      fail(err);
    }
  };

  const createProject = async () => {
    const name = newProject?.trim();
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await mutate<Project>("ws.project.add", { name });
      set({ projectId: p.id });
      setNewProject(null);
    } catch (err) {
      if (err instanceof WorkspaceError && err.code === "duplicate") {
        console.warn(`workspace: ${err.message}`);
      } else console.error("workspace: creating the project failed", err);
      setError(
        err instanceof WorkspaceError && err.code === "duplicate"
          ? t("pform.duplicate", { name })
          : err instanceof ReadOnlyError
            ? t("readonly.error")
            : t("pform.error", { message: errorMessage(err) }),
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleReminder = (m: number) =>
    set({
      reminders: draft.reminders.includes(m)
        ? draft.reminders.filter((x) => x !== m)
        : [...draft.reminders, m].sort((a, b) => a - b),
    });
  const customCheck = customRem ? customReminder(customRem.amount, customRem.unit) : null;
  const addCustomReminder = () => {
    if (!customCheck?.ok) return;
    if (!draft.reminders.includes(customCheck.minutes)) toggleReminder(customCheck.minutes);
    setCustomRem(null);
  };
  const customReminders = draft.reminders.filter(
    (m) => !(REMINDER_PRESETS as readonly number[]).includes(m),
  );

  const preset = customRepeat ? "custom" : repeatPreset(draft.repeat);
  const setPreset = (p: RepeatPreset) => {
    setCustomRepeat(p === "custom");
    if (p === "none") set({ repeat: null });
    else if (p === "daily") set({ repeat: "FREQ=DAILY" });
    else if (p === "weekly") set({ repeat: "FREQ=WEEKLY" });
    else if (p === "monthly") set({ repeat: "FREQ=MONTHLY" });
    else {
      const days = ruleWeekdays(draft.repeat);
      set({ repeat: weeklyRule(days.length ? days : ["MO"], customInterval) });
    }
  };
  const customInterval = (() => {
    const m = /INTERVAL=(\d+)/.exec(draft.repeat ?? "");
    return m ? Number(m[1]) : 1;
  })();
  const days = ruleWeekdays(draft.repeat);
  const toggleDay = (d: Weekday) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d];
    set({ repeat: weeklyRule(next.length ? next : [d], customInterval) });
  };

  const doneCount = draft.checklist.filter((c) => c.done).length;
  const addItem = () => {
    const text = newItem.trim();
    if (!text) return;
    set({
      checklist: [...draft.checklist, { id: crypto.randomUUID(), text, done: false }],
    });
    setNewItem("");
  };

  const openPicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  };

  const fields = (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="t-meta relative inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-high pr-3 pl-2.5 text-on-surface-variant touch:h-11">
          <Icon name="folder" size={16} />
          <span className="sr-only">{t("task.project")}</span>
          <select
            value={newProject !== null ? NEW_PROJECT : (draft.projectId ?? "")}
            onChange={(e) => {
              if (e.target.value === NEW_PROJECT) {
                setNewProject("");
                return;
              }
              setNewProject(null);
              set({ projectId: e.target.value || null });
            }}
            className="max-w-44 cursor-pointer appearance-none truncate bg-transparent pr-4 text-on-surface outline-none"
          >
            <option value="" className="bg-surface">
              {t("inbox")}
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-surface">
                {p.name}
              </option>
            ))}
            {!isDraft && (
              <option value={NEW_PROJECT} className="bg-surface">
                {t("task.newProject")}
              </option>
            )}
          </select>
          <span className="pointer-events-none absolute right-2 inline-flex">
            <Icon name="expand_more" size={16} />
          </span>
        </label>
        {!isDraft && (
          <label className="t-meta relative inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-high pr-3 pl-2.5 text-on-surface-variant touch:h-11">
            <Icon name="schedule" size={16} />
            <span className="sr-only">{t("task.status")}</span>
            <select
              value={draft.status}
              onChange={(e) => set({ status: e.target.value as TaskDraft["status"] })}
              className="cursor-pointer appearance-none bg-transparent pr-4 text-on-surface outline-none"
            >
              {(["todo", "doing", "done"] as const).map((s) => (
                <option key={s} value={s} className="bg-surface">
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-2 inline-flex">
              <Icon name="expand_more" size={16} />
            </span>
          </label>
        )}
        {!isDraft && (timing || task.status !== "done") && (
          <button
            type="button"
            onClick={() => (timing ? timer.open() : timer.start({ taskId: task.id }))}
            className="t-meta inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-container px-3 text-accent transition-state hover:brightness-125 touch:h-11"
          >
            <Icon name="timer" size={16} filled={timing} />
            {timing ? t("timer.runningTask") : t("timer.button")}
          </button>
        )}
      </div>

      {newProject !== null && (
        <div className="mt-2 flex items-center gap-2">
          <input
            value={newProject}
            onChange={(e) => setNewProject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void createProject();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setNewProject(null);
              }
            }}
            aria-label={t("task.newProjectName")}
            placeholder={t("task.newProjectName")}
            // biome-ignore lint/a11y/noAutofocus: щойно вибрали «Новий проєкт…» — одразу назва
            autoFocus
            className="t-label h-10 min-w-0 flex-1 rounded-lg bg-bg px-3 outline-none focus:ring-accent touch:h-11"
          />
          <ActionButton
            tone="accent"
            disabled={busy || !newProject.trim()}
            onClick={() => void createProject()}
          >
            {t("task.newProjectCreate")}
          </ActionButton>
          <IconButton icon="close" label={t("common.cancel")} onClick={() => setNewProject(null)} />
        </div>
      )}

      <Label>{t("task.priority")}</Label>
      <div
        role="radiogroup"
        aria-label={t("task.priority")}
        className="grid grid-cols-4 gap-1 rounded-xl bg-bg p-1"
      >
        {[1, 2, 3, 4].map((p) => (
          // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={draft.priority === p}
            onClick={() => set({ priority: p })}
            className={cn(
              "t-label h-10 rounded-lg transition-state touch:h-11",
              draft.priority === p
                ? "bg-on-surface text-bg"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            P{p}
          </button>
        ))}
      </div>
      <p className="t-meta pt-2 text-on-surface-muted">
        {t(`prio.hint.${draft.priority}` as "prio.hint.1")}
      </p>

      <Label>{t("task.when")}</Label>
      <div
        className={cn(
          "grid gap-2",
          variant === "panel" ? "grid-cols-1" : "grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]",
        )}
      >
        <div className="relative flex h-12 items-center gap-2.5 rounded-xl bg-bg px-3.5">
          <Icon name="calendar_today" size={18} className="text-on-surface-muted" />
          <button
            type="button"
            onClick={() => openPicker(dateRef.current)}
            className="t-task min-w-0 flex-1 truncate text-left"
          >
            {draft.dueDate ? dateFieldLabel(draft.dueDate, today, locale, t) : t("date.none")}
          </button>
          <input
            ref={dateRef}
            type="date"
            aria-label={t("task.date")}
            value={draft.dueDate ?? ""}
            onChange={(e) => set({ dueDate: e.target.value || null })}
            className="pointer-events-none absolute bottom-0 left-4 size-px opacity-0"
            tabIndex={-1}
          />
        </div>
        <div className="relative flex h-12 items-center gap-2.5 rounded-xl bg-bg px-3.5">
          <Icon name="schedule" size={18} className="text-on-surface-muted" />
          <button
            type="button"
            disabled={!draft.dueDate}
            onClick={() => openPicker(timeRef.current)}
            className="t-task min-w-0 flex-1 truncate text-left tabular-nums disabled:text-on-surface-muted"
          >
            {draft.dueTime ?? t("task.noTime")}
          </button>
          <input
            ref={timeRef}
            type="time"
            aria-label={t("task.time")}
            value={draft.dueTime ?? ""}
            onChange={(e) => set({ dueTime: e.target.value || null })}
            className="pointer-events-none absolute bottom-0 left-4 size-px opacity-0"
            tabIndex={-1}
          />
        </div>
      </div>

      {draft.dueDate && (
        <div className="flex gap-4 pt-2">
          <button
            type="button"
            onClick={() => set({ dueDate: null, dueTime: null, repeat: null })}
            className="t-meta min-h-8 text-on-surface-muted hover:text-on-surface touch:min-h-11"
          >
            {t("task.clearDate")}
          </button>
          {draft.dueTime && (
            <button
              type="button"
              onClick={() => set({ dueTime: null })}
              className="t-meta min-h-8 text-on-surface-muted hover:text-on-surface touch:min-h-11"
            >
              {t("task.clearTime")}
            </button>
          )}
        </div>
      )}

      <Label>{t("plan.menu.estimate")}</Label>
      <EstimateField
        value={draft.estimateMin}
        onChange={(estimateMin) => set({ estimateMin })}
        clearable
      />
      {suggested && draft.estimateMin === null && (
        <p className="t-meta flex flex-wrap items-center gap-x-3 pt-1 font-normal text-on-surface-variant">
          {t(suggested.basis === "project" ? "task.estimateProject" : "task.estimateLike", {
            time: formatMinutes(suggested.minutes, t),
          })}
          <button
            type="button"
            onClick={() => set({ estimateMin: suggested.minutes })}
            className="t-label min-h-10 text-accent touch:min-h-11"
          >
            {t("task.estimateTake")}
          </button>
        </p>
      )}

      <Label>{t("task.reminders")}</Label>
      <div className="flex flex-wrap gap-2">
        {REMINDER_PRESETS.map((m) => (
          <ToggleChip
            key={m}
            selected={draft.reminders.includes(m)}
            onClick={() => toggleReminder(m)}
          >
            {reminderLabel(m, t)}
          </ToggleChip>
        ))}
        {customReminders.map((m) => (
          <ToggleChip
            key={m}
            selected
            onClick={() => toggleReminder(m)}
            label={t("task.remRemove", { label: reminderLabel(m, t) })}
          >
            {reminderLabel(m, t)}
          </ToggleChip>
        ))}
        {!customRem && (
          <ToggleChip
            selected={false}
            icon="add"
            onClick={() => setCustomRem({ amount: "15", unit: "min" })}
          >
            {t("task.remCustom")}
          </ToggleChip>
        )}
      </div>
      {customRem && (
        <div className="mt-2 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              aria-label={t("task.remAmount")}
              aria-invalid={customCheck?.ok === false}
              aria-describedby={customCheck?.ok === false ? `${ids}-rem-error` : undefined}
              value={customRem.amount}
              onChange={(e) => setCustomRem({ ...customRem, amount: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomReminder();
                }
              }}
              className={cn(
                "t-label h-10 w-20 rounded-lg bg-bg px-3 outline-none touch:h-11",
                customCheck?.ok === false ? "ring-danger" : "focus:ring-accent",
              )}
            />
            <select
              aria-label={t("task.remUnit")}
              value={customRem.unit}
              onChange={(e) => setCustomRem({ ...customRem, unit: e.target.value as ReminderUnit })}
              className="t-label h-10 rounded-lg bg-bg px-2 outline-none touch:h-11"
            >
              {(Object.keys(REMINDER_UNITS) as ReminderUnit[]).map((u) => (
                <option key={u} value={u} className="bg-surface">
                  {t(`task.unit.${u}`)}
                </option>
              ))}
            </select>
            <ActionButton onClick={addCustomReminder} disabled={!customCheck?.ok}>
              {t("task.remAdd")}
            </ActionButton>
            <IconButton
              icon="close"
              label={t("common.cancel")}
              onClick={() => setCustomRem(null)}
            />
          </div>
          {customCheck?.ok === false && (
            <p id={`${ids}-rem-error`} role="alert" className="t-meta text-danger">
              {t(customCheck.error === "tooLarge" ? "task.remTooLarge" : "task.remInvalid")}
            </p>
          )}
        </div>
      )}
      {draft.reminders.length > 0 && (
        <p className="t-meta pt-2 text-on-surface-muted">{t("task.remindersNote")}</p>
      )}

      <Label>{t("task.repeat")}</Label>
      <div className="flex flex-wrap gap-2">
        {(["none", "daily", "weekly", "monthly"] as const).map((p) => (
          <ToggleChip key={p} selected={preset === p} onClick={() => setPreset(p)}>
            {t(`repeat.${p}`)}
          </ToggleChip>
        ))}
        <ToggleChip selected={preset === "custom"} icon="add" onClick={() => setPreset("custom")}>
          {t("repeat.custom")}
        </ToggleChip>
      </div>
      {preset === "custom" && (
        <div className="mt-3 flex flex-col gap-2">
          <fieldset aria-label={t("task.repeatDays")} className="flex min-w-0 flex-wrap gap-1.5">
            {WEEKDAYS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days.includes(d)}
                onClick={() => toggleDay(d)}
                className={cn(
                  "t-label size-10 rounded-full transition-state touch:size-11",
                  days.includes(d)
                    ? "bg-accent-container text-accent"
                    : "bg-surface-high text-on-surface-variant",
                )}
              >
                {weekdayName(d, locale)}
              </button>
            ))}
          </fieldset>
          <label className="t-meta flex items-center gap-2 text-on-surface-variant">
            {t("task.repeatEvery")}
            <input
              type="number"
              min={1}
              max={52}
              value={customInterval}
              onChange={(e) => {
                const n = Math.max(1, Math.min(52, Number(e.target.value) || 1));
                set({ repeat: weeklyRule(days.length ? days : ["MO"], n) });
              }}
              className="t-label h-9 w-16 rounded-lg bg-bg px-2 text-on-surface outline-none touch:h-11"
            />
          </label>
        </div>
      )}
      {draft.repeat && !draft.dueDate && (
        <p className="t-meta pt-2 text-on-surface-muted">{t("task.repeatNeedsDate")}</p>
      )}
    </>
  );

  const extra = (
    <>
      <Label>
        {draft.checklist.length
          ? t("task.checklist", { done: doneCount, total: draft.checklist.length })
          : t("task.checklistEmpty")}
      </Label>
      <ul className="flex flex-col">
        {draft.checklist.map((item, i) => (
          <li key={item.id} className="group flex min-h-10 items-center gap-3 touch:min-h-11">
            <TaskCheck
              square
              done={item.done}
              label={item.text}
              onClick={() =>
                set({
                  checklist: draft.checklist.map((c, j) => (j === i ? { ...c, done: !c.done } : c)),
                })
              }
            />
            <span
              className={cn(
                "t-body min-w-0 flex-1",
                item.done && "text-on-surface-muted line-through decoration-surface-bright",
              )}
            >
              {item.text}
            </span>
            <IconButton
              icon="close"
              label={t("task.checklistRemove", { text: item.text })}
              onClick={() => set({ checklist: draft.checklist.filter((_, j) => j !== i) })}
              className="size-8 text-on-surface-muted touch:size-11"
            />
          </li>
        ))}
        <li className="flex min-h-10 items-center gap-3 touch:min-h-11">
          <span className="flex size-6 items-center justify-center text-accent">
            <Icon name="add" size={20} />
          </span>
          <input
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addItem();
              }
            }}
            onBlur={addItem}
            placeholder={t("task.checklistAdd")}
            aria-label={t("task.checklistNew")}
            className="t-body min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-surface-variant"
          />
        </li>
      </ul>

      {!isDraft && (
        <Subtasks parent={task} rows={subtasks.data} onOpen={(id) => openTask(id)} onError={fail} />
      )}

      <Label htmlFor={`${ids}-note`}>{t("task.note")}</Label>
      <textarea
        id={`${ids}-note`}
        value={draft.note}
        onChange={(e) => set({ note: e.target.value })}
        placeholder={t("task.notePlaceholder")}
        rows={3}
        className="t-body w-full resize-y rounded-2xl bg-bg px-4 py-3.5 text-on-surface-variant outline-none placeholder:text-on-surface-muted focus:text-on-surface"
      />

      <NoteLinks
        links={draft.links}
        onChange={(links) => set({ links })}
        onOpen={(path) => {
          onClose();
          goNotes({ view: "note", path });
        }}
      />

      {!isDraft && (
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className={cn(
            "t-label mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full border transition-state",
            confirmDelete
              ? "border-danger text-danger"
              : "border-outline-variant text-on-surface-variant hover:text-on-surface",
          )}
        >
          <Icon name="delete" size={18} />
          {confirmDelete ? t("task.deleteConfirm") : t("task.delete")}
        </button>
      )}
    </>
  );

  return (
    <form onSubmit={save} className="flex min-h-full flex-col">
      <div className={cn("flex-1", variant === "panel" ? "px-5 pt-5" : "px-1")}>
        <div className="flex items-start gap-3.5 pb-3">
          <span className="pt-1">
            {!isDraft && (
              <TaskCheck
                square
                done={draft.status === "done"}
                label={t("task.markDone")}
                onClick={() => set({ status: draft.status === "done" ? "todo" : "done" })}
              />
            )}
          </span>
          <textarea
            value={draft.title}
            onChange={(e) => set({ title: e.target.value.replace(/\n/g, " ") })}
            aria-label={t("task.name")}
            // biome-ignore lint/a11y/noAutofocus: у шторці фокус одразу на назві; панель на ПК фокус не забирає
            autoFocus={variant === "sheet"}
            rows={2}
            className={cn(
              "t-screen min-w-0 flex-1 resize-none bg-transparent outline-none",
              draft.status === "done" && "text-on-surface-muted line-through",
            )}
          />
        </div>
        {!isDraft && task.source === "agent" && (
          <p className="t-meta -mt-1 flex items-center gap-2 pb-3 text-on-surface-muted">
            <AgentMark />
            {t("task.fromAgent")}
          </p>
        )}
        {fields}
        {extra}
        {error && (
          <p role="alert" className="t-body pt-3 text-danger">
            {error}
          </p>
        )}
        {askSubs && (
          <div role="alert" className="mt-4 flex flex-col gap-3 rounded-2xl bg-bg p-4">
            <p className="t-title">{t("confirm.subtasksTitle")}</p>
            <p className="t-body text-on-surface-variant">
              {t("confirm.subtasksText", { title: draft.title.trim(), n: openSubs })}
            </p>
            <SubtasksChoice onAnswer={(all) => void save(undefined, all)} />
          </div>
        )}
      </div>
      <div
        className={cn(
          "sticky mt-5 flex gap-2.5 border-t border-outline-variant pt-4",
          variant === "panel"
            ? "bottom-0 bg-surface-low px-5 pb-4"
            : "-bottom-4 bg-surface px-1 pb-8",
        )}
      >
        <ActionButton tone="outline" size="lg" className="flex-1" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton
          tone="accent"
          size="lg"
          type="submit"
          disabled={busy || !draft.title.trim()}
          className="flex-[1.5]"
        >
          {t("common.save")}
        </ActionButton>
      </div>
    </form>
  );
}

const NEW_PROJECT = "__new_project__";

/**
 * Підзадачі (`parent_id`): відмітити, відкрити, видалити, додати — одразу в базі (не чекають
 * «Зберегти»). Додана підзадача — у тому ж проєкті, що й батько.
 */
function Subtasks({
  parent,
  rows,
  onOpen,
  onError,
}: {
  parent: TaskView;
  rows: TaskView[] | undefined;
  onOpen(id: string): void;
  onError(e: unknown): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const actions = useTaskActions();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = (rows ?? []).filter((x) => x.status !== "cancelled");
  const done = list.filter((x) => x.status === "done").length;
  const add = async () => {
    const title = text.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      await mutate("ws.task.add", { title, parentId: parent.id });
      setText("");
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Label>
        {list.length ? t("task.subtasks", { done, total: list.length }) : t("task.subtasksEmpty")}
      </Label>
      <ul className="flex flex-col">
        {list.map((s) => (
          <li key={s.id} className="group flex min-h-10 items-center gap-3 touch:min-h-11">
            <TaskCheck
              done={s.status === "done"}
              label={t(s.status === "done" ? "row.reopen" : "row.complete", { title: s.title })}
              onClick={() => actions.toggle(s)}
            />
            <button
              type="button"
              onClick={() => onOpen(s.id)}
              aria-label={t("task.subtaskOpen", { title: s.title })}
              className={cn(
                "t-body min-h-10 min-w-0 flex-1 truncate text-left hover:underline touch:min-h-11",
                s.status === "done" &&
                  "text-on-surface-muted line-through decoration-surface-bright",
              )}
            >
              {s.title}
            </button>
            <IconButton
              icon="close"
              label={t("task.subtaskDelete", { title: s.title })}
              onClick={() => mutate("ws.task.delete", { id: s.id }).catch(onError)}
              className="size-8 text-on-surface-muted touch:size-11"
            />
          </li>
        ))}
        <li className="flex min-h-10 items-center gap-3 touch:min-h-11">
          <span className="flex size-6 items-center justify-center text-accent">
            <Icon name="subdirectory_arrow_right" size={20} />
          </span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void add();
              }
            }}
            placeholder={t("task.subtaskAdd")}
            aria-label={t("task.subtaskNew")}
            className="t-body min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-surface-variant"
          />
          {text.trim() && (
            <IconButton
              icon="add"
              label={t("task.subtaskAdd")}
              onClick={() => void add()}
              className="size-8 text-accent touch:size-11"
            />
          )}
        </li>
      </ul>
    </>
  );
}

/**
 * Пов'язані нотатки задачі (`links_json`, `kind: note`): рядок — відкрити нотатку, «×» —
 * відв'язати; «Прив'язати нотатку» — пошук [[ ]] по сховищу. Видалена нотатка — «Нотатка недоступна».
 */
function NoteLinks({
  links,
  onChange,
  onOpen,
}: {
  links: TaskDraft["links"];
  onChange(links: TaskDraft["links"]): void;
  onOpen(path: string): void;
}) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const notes = links.filter((l) => l.kind === "note");
  const all = useCommand<NoteSummary[]>(
    "notes.list",
    { recursive: true },
    { skip: notes.length === 0 },
  );
  const exists = (ref: string) => !all.data || all.data.some((n) => n.path === ref);
  return (
    <>
      <Label>{t("task.links")}</Label>
      {notes.length > 0 && (
        <ul className="flex flex-col overflow-hidden rounded-2xl bg-bg">
          {notes.map((l) => {
            const ok = exists(l.ref);
            const title = l.title || l.ref.replace(/^.*\//, "").replace(/\.md$/i, "");
            return (
              <li
                key={l.ref}
                className="flex items-center gap-1 border-b border-outline-variant last:border-b-0"
              >
                <button
                  type="button"
                  disabled={!ok}
                  onClick={() => onOpen(l.ref)}
                  aria-label={ok ? t("task.openNote", { title }) : undefined}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left transition-state enabled:hover:bg-surface-high"
                >
                  <Icon
                    name={ok ? "description" : "link_off"}
                    size={20}
                    className={ok ? "text-accent" : "text-on-surface-muted"}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={cn("t-label truncate", !ok && "text-on-surface-muted")}>
                      {title}
                    </span>
                    <span className="t-caption truncate text-on-surface-muted">
                      {ok ? l.ref : t("task.noteMissing")}
                    </span>
                  </span>
                  {ok && <Icon name="chevron_right" size={18} className="text-on-surface-muted" />}
                </button>
                <IconButton
                  icon="close"
                  label={t("task.unlinkNote", { title })}
                  onClick={() => onChange(links.filter((x) => x !== l))}
                  className="mr-1 text-on-surface-muted"
                />
              </li>
            );
          })}
        </ul>
      )}
      {picking ? (
        <div className="mt-2 flex flex-col gap-2 rounded-2xl bg-bg p-3">
          <NotePicker
            autoFocus
            exclude={notes.map((l) => l.ref)}
            onPick={(n) => {
              onChange([...links, { kind: "note", ref: n.path, title: n.title }]);
              setPicking(false);
            }}
          />
          <ActionButton tone="outline" onClick={() => setPicking(false)}>
            {t("task.linkCancel")}
          </ActionButton>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="t-label mt-2 flex min-h-10 items-center gap-2 font-medium text-accent touch:min-h-11"
        >
          <span className="font-mono">[[ ]]</span>
          {t("task.linkNote")}
        </button>
      )}
    </>
  );
}
