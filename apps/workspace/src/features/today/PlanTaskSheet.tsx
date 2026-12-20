import { cn, Icon, Sheet } from "@study/ui";
import { addDays, deviceTimeZone, type TaskView, type TimerView } from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useWorkspace } from "../../shared/data";
import { earlierSlots, restorePlanInput } from "../../shared/dayPlan";
import { dayMonth, weekdayShort } from "../../shared/format";
import { parseMinutes } from "../../shared/timer";
import { ActionButton } from "../../shared/ui";

/** Задача в плані (поставлена — з часом, «не вміщається» — без нього). */
export interface PlanEntry {
  taskId: string;
  title: string;
  projectId: string | null;
  minutes: number;
  start: string | null;
  end: string | null;
}

const ESTIMATES = [15, 30, 60, 90] as const;

/**
 * Меню задачі в плані (SCREENS §22, макет 28): Почати зараз, Зробити раніше…, На завтра,
 * Не сьогодні, оцінка часу, Скасувати задачу… (з підтвердженням). Після дії — тост із
 * «Скасувати», що повертає попередній стан (`ws.task.update` / `ws.day.unskip` / стоп таймера).
 */
export function PlanTaskSheet({
  entry,
  task,
  projectName,
  today,
  onClose,
}: {
  entry: PlanEntry | null;
  task: TaskView | undefined;
  projectName: string | null;
  today: string;
  onClose(): void;
}) {
  const { t } = useI18n();
  const description = entry
    ? [
        ...(entry.start && entry.end ? [`${entry.start}–${entry.end}`] : []),
        ...(projectName ? [projectName] : []),
        ...(task ? [`P${task.priority}`] : []),
        ...(task?.dueLocalDate === today ? [t("plan.dueToday")] : []),
      ].join(" · ")
    : undefined;
  return (
    <Sheet
      open={entry !== null}
      onOpenChange={(o) => !o && onClose()}
      title={entry?.title ?? ""}
      description={description || undefined}
      closeLabel={t("common.close")}
    >
      {entry && (
        <Menu key={entry.taskId} entry={entry} task={task} today={today} onClose={onClose} />
      )}
    </Sheet>
  );
}

function Menu({
  entry,
  task,
  today,
  onClose,
}: {
  entry: PlanEntry;
  task: TaskView | undefined;
  today: string;
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [earlier, setEarlier] = useState(false);
  const [custom, setCustom] = useState("");
  const [ownEstimate, setOwnEstimate] = useState(false);
  const [estimateText, setEstimateText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const tomorrow = addDays(today, 1);
  const tomorrowLabel = `${weekdayShort(tomorrow, locale)}, ${dayMonth(tomorrow, locale)}`;
  const dueToday = task?.dueLocalDate === today;
  const slots = earlierSlots(Date.now(), deviceTimeZone(), entry.start ?? "23:30");
  const estimate = task?.estimateMin ?? null;

  /** Дія → закрити шторку → тост із «Скасувати». */
  const run = async (fn: () => Promise<{ text: string; undo?: () => Promise<unknown> }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      onClose();
      const undo = r.undo;
      agent.notice(
        r.text,
        undo
          ? {
              label: t("common.undo"),
              run: () => {
                undo().catch((e: unknown) => {
                  console.error("workspace: undo of a plan change failed", e);
                  agent.notice(errorMessage(e));
                });
              },
            }
          : undefined,
      );
    } catch (e) {
      console.error("workspace: changing the day plan failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
      setBusy(false);
    }
  };
  const restore = () =>
    task ? mutate("ws.task.update", restorePlanInput(task)) : Promise.resolve();

  const startNow = () =>
    run(async () => {
      const view = await mutate<TimerView>("ws.timer.start", { taskId: entry.taskId, minutes: 25 });
      await mutate("ws.day.pin", { taskId: entry.taskId, time: "now" });
      return {
        text: t("plan.started", { title: entry.title }),
        undo: async () => {
          await mutate("ws.timer.delete", { id: view.entry.id });
          await restore();
        },
      };
    });
  const moveEarlier = (time: string) =>
    run(async () => {
      await mutate("ws.day.move", { taskId: entry.taskId, to: "earlier", time });
      return { text: t("plan.movedTo", { time }), undo: restore };
    });
  const toTomorrow = () =>
    run(async () => {
      await mutate("ws.day.move", { taskId: entry.taskId, to: "tomorrow" });
      return { text: t("plan.movedTomorrow", { title: entry.title }), undo: restore };
    });
  const notToday = () =>
    run(async () => {
      await mutate("ws.day.skip", { taskId: entry.taskId, date: today });
      return {
        text: t("plan.skippedOne", { title: entry.title }),
        undo: () => mutate("ws.day.unskip", { taskId: entry.taskId, date: today }),
      };
    });
  const setEstimate = (min: number) =>
    run(async () => {
      await mutate("ws.task.update", { id: entry.taskId, estimateMin: min });
      return {
        text: t("plan.estimated", { time: t("time.min", { n: min }) }),
        undo: () => mutate("ws.task.update", { id: entry.taskId, estimateMin: estimate }),
      };
    });
  const cancelTask = () =>
    run(async () => {
      const prev = task?.status === "doing" ? "doing" : "todo";
      await mutate("ws.task.update", { id: entry.taskId, status: "cancelled" });
      return {
        text: t("plan.cancelled", { title: entry.title }),
        undo: () => mutate("ws.task.update", { id: entry.taskId, status: prev }),
      };
    });

  const disabled = busy || readOnly;
  return (
    <div className="flex flex-col gap-4 pb-2">
      <ul className="flex flex-col overflow-hidden rounded-2xl bg-bg">
        <MenuRow
          icon="play_arrow"
          accent
          title={t("plan.menu.start")}
          detail={t("plan.menu.startDetail")}
          disabled={disabled}
          onClick={() => void startNow()}
        />
        <MenuRow
          icon="arrow_upward"
          title={t("plan.menu.earlier")}
          detail={
            slots.length
              ? t("plan.menu.earlierDetail", { times: [...slots, t("plan.menu.own")].join(" · ") })
              : t("plan.menu.earlierNone")
          }
          disabled={disabled}
          expanded={earlier}
          onClick={() => setEarlier((v) => !v)}
        >
          {earlier && (
            <div className="flex flex-wrap items-center gap-2 px-4 pb-3 pl-16">
              {slots.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={disabled}
                  onClick={() => void moveEarlier(s)}
                  className="t-label h-9 rounded-full bg-surface-high px-3.5 tabular-nums transition-state hover:bg-surface-highest touch:h-11"
                >
                  {s}
                </button>
              ))}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (/^\d{2}:\d{2}$/.test(custom)) void moveEarlier(custom);
                }}
              >
                <input
                  type="time"
                  value={custom}
                  aria-label={t("plan.menu.ownTime")}
                  onChange={(e) => setCustom(e.target.value)}
                  className="t-label h-9 rounded-full bg-surface-high px-3 outline-none focus:ring-accent touch:h-11"
                />
                <ActionButton type="submit" tone="outline" disabled={disabled || !custom}>
                  {t("plan.menu.set")}
                </ActionButton>
              </form>
            </div>
          )}
        </MenuRow>
        <MenuRow
          icon="arrow_forward"
          title={t("plan.menu.tomorrow")}
          detail={
            dueToday
              ? t("plan.menu.tomorrowDue", { day: tomorrowLabel })
              : t("plan.menu.tomorrowDetail", { day: tomorrowLabel })
          }
          disabled={disabled}
          onClick={() => void toTomorrow()}
        />
        <MenuRow
          icon="close"
          title={t("plan.menu.skip")}
          detail={t("plan.menu.skipDetail")}
          disabled={disabled}
          onClick={() => void notToday()}
        />
      </ul>
      <section className="flex flex-col gap-2">
        <h3 className="t-section text-on-surface-muted">{t("plan.menu.estimate")}</h3>
        <div className="flex flex-wrap gap-2">
          {ESTIMATES.map((m) => {
            const on = estimate === m;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => void setEstimate(m)}
                className={cn(
                  "t-label inline-flex h-9 items-center gap-1 rounded-full px-3.5 transition-state touch:h-11",
                  on ? "bg-accent-container text-accent" : "bg-bg hover:bg-surface-high",
                )}
              >
                {on && <Icon name="check" size={16} />}
                {t("time.min", { n: m })}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={estimate !== null && !ESTIMATES.includes(estimate as 15)}
            disabled={disabled}
            onClick={() => setOwnEstimate((v) => !v)}
            className={cn(
              "t-label h-9 rounded-full px-3.5 transition-state touch:h-11",
              estimate !== null && !ESTIMATES.includes(estimate as 15)
                ? "bg-accent-container text-accent"
                : "bg-bg hover:bg-surface-high",
            )}
          >
            {estimate !== null && !ESTIMATES.includes(estimate as 15)
              ? t("time.min", { n: estimate })
              : t("plan.menu.own")}
          </button>
        </div>
        {ownEstimate && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const m = parseMinutes(estimateText, 1440);
              if (m) void setEstimate(m);
            }}
          >
            <input
              inputMode="numeric"
              value={estimateText}
              aria-label={t("plan.menu.ownEstimate")}
              placeholder={t("plan.menu.ownEstimate")}
              onChange={(e) => setEstimateText(e.target.value)}
              className="t-body h-10 w-40 rounded-xl bg-bg px-3 outline-none placeholder:text-on-surface-muted focus:ring-accent touch:h-11"
            />
            <ActionButton type="submit" tone="outline" disabled={disabled || !estimateText.trim()}>
              {t("plan.menu.set")}
            </ActionButton>
          </form>
        )}
      </section>
      {confirm ? (
        <div role="alert" className="ring-danger flex flex-col gap-3 rounded-2xl p-4">
          <p className="t-body">{t("plan.menu.cancelConfirm", { title: entry.title })}</p>
          <div className="flex flex-wrap gap-2">
            <ActionButton tone="danger" disabled={disabled} onClick={() => void cancelTask()}>
              {t("plan.menu.cancelYes")}
            </ActionButton>
            <ActionButton tone="outline" onClick={() => setConfirm(false)}>
              {t("plan.menu.cancelNo")}
            </ActionButton>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setConfirm(true)}
          className="ring-danger t-label inline-flex h-12 items-center justify-center gap-2 rounded-full text-danger transition-state hover:bg-surface-high disabled:opacity-50"
        >
          <Icon name="close" size={18} />
          {t("plan.menu.cancel")}
        </button>
      )}
    </div>
  );
}

function MenuRow({
  icon,
  title,
  detail,
  accent,
  disabled,
  expanded,
  onClick,
  children,
}: {
  icon: string;
  title: string;
  detail: string;
  accent?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  onClick(): void;
  children?: ReactNode;
}) {
  return (
    <li className="border-b border-outline-variant last:border-b-0">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={expanded}
        onClick={onClick}
        className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition-state hover:bg-surface-high disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            accent ? "bg-accent text-on-accent" : "bg-surface-high text-on-surface",
          )}
        >
          <Icon name={icon} size={20} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="t-label">{title}</span>
          <span className="t-caption text-on-surface-muted">{detail}</span>
        </span>
      </button>
      {children}
    </li>
  );
}
