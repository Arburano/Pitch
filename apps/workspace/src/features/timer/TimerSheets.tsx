import { cn, Icon, IconButton, Sheet, Skeleton } from "@study/ui";
import type { ProjectWithStats, TaskView, TimerView } from "@study/workspace-module";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { startInput, TIMER_MODES, type TimerMode } from "../../shared/timer";
import { type TimerTarget, useTimerActions } from "../../shared/timerActions";
import { ActionButton, Empty, ErrorCard } from "../../shared/ui";
import { LargeClock } from "./Clock";

function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  const cls = "t-caption block pt-5 pb-2 tracking-wide text-on-surface-muted uppercase";
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {children}
    </label>
  ) : (
    <h3 className={cls}>{children}</h3>
  );
}

/** Шторка старту: режим (25 / 50 / секундомір / своє), задача (пошук), проєкт. */
export function TimerStartSheet({
  target,
  onClose,
  onNotice,
}: {
  target: TimerTarget | null;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("timer.startTitle")}
      closeLabel={t("common.close")}
    >
      {target && <StartForm target={target} onClose={onClose} onNotice={onNotice} />}
    </Sheet>
  );
}

function StartForm({
  target,
  onClose,
  onNotice,
}: {
  target: TimerTarget;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const { current } = useTimerActions();
  const ids = useId();
  const tasks = useCommand<TaskView[]>("ws.task.list", { open: true, sort: "due" }, { once: true });
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true }, { once: true });
  const [mode, setMode] = useState<TimerMode>("25");
  const [custom, setCustom] = useState("30");
  const [taskId, setTaskId] = useState<string | null>(target.taskId ?? null);
  const [projectId, setProjectId] = useState<string | null>(target.projectId ?? null);
  const [projectTouched, setProjectTouched] = useState(Boolean(target.projectId));
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const task = tasks.data?.find((x) => x.id === taskId) ?? null;
  // Проєкт за замовчуванням — проєкт задачі, доки користувач не вибрав інший.
  useEffect(() => {
    if (task && !projectTouched) setProjectId(task.projectId);
  }, [task, projectTouched]);

  const input = startInput(mode, custom);
  const q = query.trim().toLocaleLowerCase();
  const candidates = (tasks.data ?? [])
    .filter((x) =>
      q ? x.title.toLocaleLowerCase().includes(q) : !projectId || x.projectId === projectId,
    )
    .slice(0, 6);
  const names = new Map(projects.data?.map((p) => [p.id, p.name]));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !input) return;
    if (current && !confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mutate("ws.timer.start", {
        ...input,
        ...(taskId ? { taskId } : {}),
        ...(projectId ? { projectId } : {}),
      });
      onNotice(t("timer.started"));
      onClose();
    } catch (err) {
      console.error("workspace: starting the timer failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("timer.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const failed = [tasks, projects].find((x) => x.status === "error");
  if (failed?.status === "error") {
    return <ErrorCard title={t("state.error")} message={failed.message} onRetry={failed.retry} />;
  }

  return (
    <form onSubmit={submit} className="flex min-h-full flex-col">
      <div className="flex-1 px-1">
        <Label>{t("timer.mode")}</Label>
        <div
          role="radiogroup"
          aria-label={t("timer.mode")}
          className="grid grid-cols-2 gap-1 rounded-xl bg-bg p-1"
        >
          {TIMER_MODES.map((m) => (
            // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "t-label h-10 rounded-lg whitespace-nowrap transition-state touch:h-11",
                mode === m
                  ? "bg-on-surface text-bg"
                  : "text-on-surface-variant hover:text-on-surface",
              )}
            >
              {t(`timer.mode.${m}`)}
            </button>
          ))}
        </div>
        {mode === "custom" && (
          <div className="flex flex-col gap-1.5 pt-3">
            <label htmlFor={`${ids}-min`} className="t-meta text-on-surface-variant">
              {t("timer.customMinutes")}
            </label>
            <input
              id={`${ids}-min`}
              type="text"
              inputMode="numeric"
              value={custom}
              aria-invalid={!input}
              aria-describedby={!input ? `${ids}-min-error` : undefined}
              onChange={(e) => setCustom(e.target.value)}
              className={cn(
                "t-label h-11 w-28 rounded-lg bg-bg px-3 tabular-nums outline-none",
                input ? "focus:ring-accent" : "ring-danger",
              )}
            />
            {!input && (
              <p id={`${ids}-min-error`} role="alert" className="t-meta text-danger">
                {t("timer.customInvalid")}
              </p>
            )}
          </div>
        )}

        <Label htmlFor={`${ids}-q`}>{t("timer.task")}</Label>
        {task ? (
          <div className="flex min-h-12 items-center gap-3 rounded-xl bg-accent-container px-3.5 py-2 text-accent">
            <Icon name="task_alt" size={18} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-label truncate text-on-surface">{task.title}</span>
              <span className="t-caption truncate text-on-surface-muted">
                {task.projectId ? (names.get(task.projectId) ?? "") : t("inbox")}
              </span>
            </span>
            <IconButton
              icon="close"
              label={t("timer.taskClear")}
              onClick={() => setTaskId(null)}
              className="rounded-full text-on-surface-variant"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex h-11 items-center gap-2.5 rounded-xl bg-bg px-3.5">
              <Icon name="search" size={18} className="text-on-surface-muted" />
              <input
                id={`${ids}-q`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("timer.taskSearch")}
                className="t-body min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-surface-muted"
              />
            </div>
            {!tasks.data ? (
              <Skeleton className="h-24" />
            ) : candidates.length === 0 ? (
              <p className="t-meta px-1 py-2 text-on-surface-muted">{t("timer.taskEmpty")}</p>
            ) : (
              <ul className="flex flex-col">
                {candidates.map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setTaskId(x.id);
                        setQuery("");
                      }}
                      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left transition-state hover:bg-surface-high"
                    >
                      <Icon name="radio_button_unchecked" size={18} className="text-outline" />
                      <span className="t-body min-w-0 flex-1 truncate">{x.title}</span>
                      <span className="t-caption max-w-32 shrink-0 truncate text-on-surface-muted">
                        {x.projectId ? (names.get(x.projectId) ?? "") : t("inbox")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <Label htmlFor={`${ids}-project`}>{t("timer.project")}</Label>
        <div className="relative flex h-11 items-center gap-2.5 rounded-xl bg-bg px-3.5">
          <Icon name="folder" size={18} className="text-on-surface-muted" />
          <select
            id={`${ids}-project`}
            value={projectId ?? ""}
            onChange={(e) => {
              setProjectTouched(true);
              setProjectId(e.target.value || null);
            }}
            className="t-body min-w-0 flex-1 cursor-pointer appearance-none bg-transparent pr-6 outline-none"
          >
            <option value="" className="bg-surface">
              {t("timer.projectNone")}
            </option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id} className="bg-surface">
                {p.name}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 inline-flex text-on-surface-muted">
            <Icon name="expand_more" size={18} />
          </span>
        </div>

        {confirm && current && (
          <p role="alert" className="t-body pt-4 text-on-surface">
            {t("timer.replaceConfirm")}
          </p>
        )}
        {error && (
          <p role="alert" className="t-body pt-3 text-danger">
            {error}
          </p>
        )}
      </div>
      <div className="sticky -bottom-4 mt-5 flex gap-2.5 border-t border-outline-variant bg-surface px-1 pt-4 pb-8">
        <ActionButton tone="outline" size="lg" className="flex-1" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton
          tone="accent"
          size="lg"
          type="submit"
          icon={confirm ? "restart_alt" : "play_arrow"}
          disabled={busy || !input}
          className="flex-[1.5]"
        >
          {confirm ? t("timer.replace") : t("timer.start")}
        </ActionButton>
      </div>
    </form>
  );
}

/** Повний таймер у шторці: великий годинник, задача й проєкт, Пауза/Стоп, нотатка до запису. */
export function TimerSheet({
  open,
  loading,
  view,
  onClose,
}: {
  open: boolean;
  loading: boolean;
  view: TimerView | null;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("timer.title")}
      closeLabel={t("common.close")}
    >
      {open &&
        (view ? (
          <TimerPanel key={view.entry.id} view={view} onClose={onClose} />
        ) : loading ? (
          <div className="flex flex-col items-center gap-4 py-6" aria-busy>
            <Skeleton className="size-60 rounded-full landscape:size-44" />
            <Skeleton className="h-6 w-40" />
          </div>
        ) : (
          <NoTimer onClose={onClose} />
        ))}
    </Sheet>
  );
}

function NoTimer({ onClose }: { onClose(): void }) {
  const { t } = useI18n();
  const timer = useTimerActions();
  return (
    <div className="py-4">
      <Empty
        icon="timer"
        title={t("timer.none")}
        text={t("timer.noneText")}
        action={
          <ActionButton
            tone="accent"
            icon="play_arrow"
            onClick={() => {
              onClose();
              timer.start();
            }}
          >
            {t("timer.startTitle")}
          </ActionButton>
        }
      />
    </div>
  );
}

type NotifyState = "unsupported" | NotificationPermission;
/** У Tauri браузерні сповіщення вимкнено (`browserNotifications`) — на Android кінець помодоро показує шторка (W7). */
const notifyState = (enabled: boolean): NotifyState =>
  !enabled || typeof Notification === "undefined" ? "unsupported" : Notification.permission;

function TimerPanel({ view, onClose }: { view: TimerView; onClose(): void }) {
  const { t } = useI18n();
  const timer = useTimerActions();
  const ids = useId();
  const { browserNotifications } = useWorkspace();
  const [note, setNote] = useState(view.entry.note ?? "");
  const [busy, setBusy] = useState(false);
  const [notify, setNotify] = useState<NotifyState>(() => notifyState(browserNotifications));
  const paused = view.state === "paused";
  const pomodoro = view.entry.kind === "pomodoro" && view.entry.plannedMinutes;

  const stop = async () => {
    setBusy(true);
    const ok = await timer.stop(note.trim() ? note.trim() : undefined);
    setBusy(false);
    if (ok) onClose();
  };
  const askNotify = async () => {
    try {
      setNotify(await Notification.requestPermission());
    } catch (err) {
      console.warn("workspace: notification permission request failed", err);
      setNotify(notifyState(browserNotifications));
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col items-center gap-4 px-1 pt-2">
        {view.otherActive > 0 && (
          <p className="t-meta flex items-center gap-1.5 self-stretch rounded-lg bg-surface-high px-3 py-2 text-on-surface-variant">
            <Icon name="devices" size={16} />
            {t("timer.other")}
          </p>
        )}
        <LargeClock entry={view.entry} />
        <div className="flex max-w-full flex-col items-center gap-1 text-center">
          <p className="t-title max-w-full truncate">
            {view.taskTitle ?? view.projectName ?? t("timer.taskNone")}
          </p>
          <p className="t-meta text-on-surface-muted">
            {[
              view.taskTitle ? (view.projectName ?? t("inbox")) : null,
              pomodoro ? t("timer.pomodoro", { n: pomodoro }) : t("timer.stopwatch"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex w-full gap-2.5">
          <ActionButton
            tone="outline"
            size="lg"
            icon={paused ? "play_arrow" : "pause"}
            className="flex-1"
            onClick={paused ? timer.resume : timer.pause}
          >
            {paused ? t("timer.resume") : t("timer.pause")}
          </ActionButton>
          <ActionButton
            tone="accent"
            size="lg"
            icon="stop"
            className="flex-1"
            disabled={busy}
            onClick={stop}
          >
            {note.trim() ? t("timer.stopSave") : t("timer.stop")}
          </ActionButton>
        </div>
        <div className="w-full">
          <label
            htmlFor={`${ids}-note`}
            className="t-caption block pt-2 pb-2 tracking-wide text-on-surface-muted uppercase"
          >
            {t("timer.note")}
          </label>
          <textarea
            id={`${ids}-note`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("timer.notePlaceholder")}
            rows={2}
            maxLength={2000}
            className="t-body w-full resize-y rounded-2xl bg-bg px-4 py-3 outline-none placeholder:text-on-surface-muted"
          />
        </div>
        {pomodoro && notify !== "unsupported" && (
          <div className="w-full pb-6">
            {notify === "default" ? (
              <ActionButton tone="secondary" icon="notifications" onClick={askNotify}>
                {t("timer.notify")}
              </ActionButton>
            ) : (
              <p className="t-meta flex items-center gap-1.5 text-on-surface-muted">
                <Icon
                  name={notify === "granted" ? "notifications_active" : "notifications_off"}
                  size={16}
                />
                {notify === "granted" ? t("timer.notifyOn") : t("timer.notifyDenied")}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
