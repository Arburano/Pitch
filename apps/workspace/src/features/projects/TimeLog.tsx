import { cn, Icon, IconButton, Skeleton } from "@study/ui";
import { deviceTimeZone, type TaskView, type TimeEntryView } from "@study/workspace-module";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { clockTime, dateFieldLabel, nowTime, todayLocal } from "../../shared/format";
import { formatDuration, groupByDay, manualEntry } from "../../shared/timer";
import { ActionButton, Empty, ErrorCard, SectionTitle } from "../../shared/ui";

interface TimeList {
  entries: TimeEntryView[];
  total: number;
  totalMs: number;
}

/**
 * Вкладка «Журнал» проєкту: записи часу по днях із сумами, видалення (з підтвердженням)
 * і форма ручного запису. Тривалість записів, що йдуть, оновлюється з кожною мутацією.
 */
export function TimeLog({
  projectId,
  tasks,
  onNotice,
}: {
  projectId: string;
  tasks: TaskView[] | undefined;
  onNotice(text: string, delay?: number): void;
}) {
  const { t } = useI18n();
  const list = useCommand<TimeList>("ws.timer.list", { projectId, limit: 500 });
  const [adding, setAdding] = useState(false);
  const titles = new Map(tasks?.map((x) => [x.id, x.title]));

  if (list.status === "error") {
    return <ErrorCard title={t("log.error")} message={list.message} onRetry={list.retry} />;
  }
  if (!list.data) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10 w-1/2" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  }
  const groups = groupByDay(list.data.entries, deviceTimeZone());
  const head = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="flex items-baseline gap-2">
        <span className="t-section text-on-surface-muted">{t("log.title")}</span>
        <span className="t-title tabular-nums">{formatDuration(list.data.totalMs, t)}</span>
      </p>
      {!adding && (
        <ActionButton icon="add" onClick={() => setAdding(true)}>
          {t("log.add")}
        </ActionButton>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      {head}
      {adding && (
        <ManualForm
          projectId={projectId}
          tasks={tasks ?? []}
          onClose={() => setAdding(false)}
          onNotice={onNotice}
        />
      )}
      {groups.length === 0
        ? !adding && <Empty icon="timer" title={t("log.empty")} text={t("log.emptyText")} />
        : groups.map((g) => (
            <section key={g.date}>
              <SectionTitle
                title={<DayTitle date={g.date} />}
                action={
                  <span className="t-meta text-on-surface-variant tabular-nums">
                    {formatDuration(g.totalMs, t)}
                  </span>
                }
                className="pt-3"
              />
              <ul className="flex flex-col">
                {g.entries.map((e) => (
                  <EntryRow
                    key={e.id}
                    entry={e}
                    title={e.taskId ? (titles.get(e.taskId) ?? null) : null}
                    onNotice={onNotice}
                  />
                ))}
              </ul>
            </section>
          ))}
    </div>
  );
}

function DayTitle({ date }: { date: string }) {
  const { t, locale } = useI18n();
  return <>{dateFieldLabel(date, todayLocal(), locale, t)}</>;
}

function EntryRow({
  entry,
  title,
  onNotice,
}: {
  entry: TimeEntryView;
  title: string | null;
  onNotice(text: string, delay?: number): void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useWorkspace();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = Date.parse(entry.startedAt);
  const range = `${clockTime(start, locale)}–${
    entry.endedAt ? clockTime(Date.parse(entry.endedAt), locale) : t("log.running")
  }`;
  const duration = formatDuration(entry.durationMs, t);
  const remove = async () => {
    setBusy(true);
    try {
      await mutate("ws.timer.delete", { id: entry.id });
      onNotice(t("log.deleted"), 0);
    } catch (err) {
      console.error("workspace: deleting the time entry failed", err);
      onNotice(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("timer.error", { message: errorMessage(err) }),
        0,
      );
      setBusy(false);
      setConfirm(false);
    }
  };
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-outline-variant py-2 last:border-b-0">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          entry.running
            ? "bg-accent-container text-accent"
            : "bg-surface-high text-on-surface-muted",
        )}
      >
        <Icon name={entry.kind === "pomodoro" ? "avg_pace" : "timer"} size={16} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-label truncate">{title ?? entry.note ?? t("timer.taskNone")}</span>
        <span className="t-meta truncate text-on-surface-muted">
          <span className="tabular-nums">{range}</span> · {t(`log.kind.${entry.kind}`)}
          {entry.note && title ? ` · ${entry.note}` : ""}
        </span>
      </span>
      <span
        className={cn(
          "t-label shrink-0 tabular-nums",
          entry.running ? "text-accent" : "text-on-surface-variant",
        )}
      >
        {duration}
      </span>
      {!entry.running &&
        (confirm ? (
          <span className="flex shrink-0 items-center gap-1">
            <ActionButton tone="outline" disabled={busy} onClick={remove}>
              {t("log.deleteConfirm")}
            </ActionButton>
            <IconButton
              icon="close"
              label={t("common.cancel")}
              onClick={() => setConfirm(false)}
              className="rounded-full"
            />
          </span>
        ) : (
          <IconButton
            icon="delete"
            label={t("log.delete", { time: range })}
            onClick={() => setConfirm(true)}
            className="rounded-full text-on-surface-muted"
          />
        ))}
    </li>
  );
}

function ManualForm({
  projectId,
  tasks,
  onClose,
  onNotice,
}: {
  projectId: string;
  tasks: TaskView[];
  onClose(): void;
  onNotice(text: string, delay?: number): void;
}) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const ids = useId();
  const [date, setDate] = useState(todayLocal);
  const [time, setTime] = useState(() => nowTime(Date.now() - 60 * 60_000));
  const [minutes, setMinutes] = useState("30");
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = manualEntry(date, time, minutes, deviceTimeZone());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!input) {
      setError(t("log.invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mutate("ws.timer.add", {
        projectId,
        ...input,
        ...(taskId ? { taskId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      onNotice(t("log.added"), 0);
      onClose();
    } catch (err) {
      console.error("workspace: adding a time entry failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("timer.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const field = "t-label h-11 w-full rounded-lg bg-bg px-3 text-on-surface outline-none";
  const label = "t-caption tracking-wide text-on-surface-muted uppercase";
  const open = tasks.filter((x) => x.status !== "cancelled");
  return (
    <form
      onSubmit={submit}
      aria-label={t("log.addTitle")}
      className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
    >
      <h3 className="t-task font-semibold">{t("log.addTitle")}</h3>
      <div className="grid grid-cols-2 gap-3 expanded:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("log.date")}</span>
          <input
            type="date"
            value={date}
            max={todayLocal()}
            onChange={(e) => setDate(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("log.start")}</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={cn(field, "tabular-nums")}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("log.minutes")}</span>
          <input
            type="text"
            inputMode="numeric"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className={cn(field, "tabular-nums")}
          />
        </label>
      </div>
      <label htmlFor={`${ids}-task`} className={label}>
        {t("timer.task")}
      </label>
      <select
        id={`${ids}-task`}
        value={taskId}
        onChange={(e) => setTaskId(e.target.value)}
        className={cn(field, "cursor-pointer")}
      >
        <option value="" className="bg-surface">
          {t("timer.taskNone")}
        </option>
        {open.map((x) => (
          <option key={x.id} value={x.id} className="bg-surface">
            {x.title}
          </option>
        ))}
      </select>
      <label htmlFor={`${ids}-note`} className={label}>
        {t("task.note")}
      </label>
      <input
        id={`${ids}-note`}
        value={note}
        maxLength={2000}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t("timer.notePlaceholder")}
        className={cn(field, "font-normal placeholder:text-on-surface-muted")}
      />
      {error && (
        <p role="alert" className="t-meta text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <ActionButton tone="outline" onClick={onClose}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton tone="accent" type="submit" icon="add" disabled={busy}>
          {t("log.save")}
        </ActionButton>
      </div>
    </form>
  );
}
