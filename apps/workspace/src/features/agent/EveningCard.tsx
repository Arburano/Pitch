import type { NoteSummary } from "@study/notes-module";
import { Icon, Skeleton } from "@study/ui";
import {
  type DayPlanResult,
  type EveningReview,
  isOfDay,
  type PlanItem,
  type TaskView,
  timeOn,
} from "@study/workspace-module";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { composeInput, eveningPicks, inboxNotes } from "../../shared/evening";
import { dayMonth, dueLabel, longDate, todayLocal } from "../../shared/format";
import { INBOX_FOLDER, useNotesActions } from "../../shared/notes";
import { notifyPrefs } from "../../shared/notifyPrefs";
import { useSpark } from "../../shared/Spark";
import { counted } from "../../shared/sayText";
import { formatMinutes } from "../../shared/timer";
import { ActionButton, ErrorCard, TaskCheck, useTaskActions } from "../../shared/ui";

/** Скільки «Вхідних» видно одразу. */
const INBOX_MAX = 5;
/** Без оцінки планер відводить задачі стільки ж. */
const DEFAULT_MIN = 30;

/**
 * Складання плану на завтра під вечірнім повідомленням Іскри (PROACTIVE.md, «Вечірній план»):
 * що вже на завтра, що не зроблено, «Вхідні». «Скласти план» — одна команда `ws.day.compose`;
 * уранці план усе одно чекає підтвердження.
 */
export function EveningCard({
  threadId,
  date,
  done,
}: {
  threadId: string;
  /** Вечір якого дня. */
  date: string;
  /** План за цей вечір уже складено. */
  done: boolean;
}) {
  const { t } = useI18n();
  const today = todayLocal();
  const review = useCommand<EveningReview>("ws.day.evening", { date });
  const [editing, setEditing] = useState(false);
  // Повідомлення прочитано — системне сповіщення за цей вечір уже зайве.
  useEffect(() => {
    if (date > notifyPrefs.get().eveningSeen) notifyPrefs.set({ eveningSeen: date });
  }, [date]);
  if (review.status === "error") {
    return <ErrorCard title={t("evening.error")} message={review.message} onRetry={review.retry} />;
  }
  const r = review.data;
  if (!r) return <Skeleton className="h-64 rounded-3xl" />;
  // День, на який складали, минув: у розмові лишається саме повідомлення.
  if (r.target < today) return null;
  return done && !editing ? (
    <EveningPlan target={r.target} onChange={() => setEditing(true)} />
  ) : (
    <EveningPicker r={r} threadId={threadId} today={today} onDone={() => setEditing(false)} />
  );
}

function EveningPicker({
  r,
  threadId,
  today,
  onDone,
}: {
  r: EveningReview;
  threadId: string;
  today: string;
  onDone(): void;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const tasks = useTaskActions();
  const { celebrate } = useSpark();
  const notes = useNotesActions();
  const list = useCommand<NoteSummary[]>("notes.list", { folder: INBOX_FOLDER, recursive: true });
  const notesCount = list.status === "ready" ? inboxNotes(list.data).length : 0;
  /** Лише те, що власник змінив: нова задача на завтра з'являється одразу позначеною. */
  const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [allInbox, setAllInbox] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLElement>(null);
  const base = eveningPicks(r);
  const isPicked = (id: string) => changed.get(id) ?? base.has(id);
  const every = [...r.tomorrow, ...r.left, ...r.inbox];
  const picked = every.filter((x) => isPicked(x.id));
  const minutes = picked.reduce((sum, x) => sum + (x.estimateMin ?? DEFAULT_MIN), 0);
  const day = dayMonth(r.target, locale);
  const inbox = allInbox ? r.inbox : r.inbox.slice(0, INBOX_MAX);

  const apply = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await mutate("ws.day.compose", composeInput(r, new Set(picked.map((x) => x.id))));
      await mutate("agent.evening.post", {
        date: r.date,
        done: true,
        text: t("evening.done", {
          date: day,
          tasks: counted("say.tasks", picked.length, locale, t),
        }),
      });
      celebrate();
      // Кнопка внизу довгої картки: складений план читають з початку.
      card.current?.closest("li")?.scrollIntoView({ block: "start" });
      onDone();
    } catch (e) {
      console.error("workspace: composing the day plan failed", e);
      agent.notice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("evening.failed", { message: errorMessage(e) }),
      );
    }
    setBusy(false);
  };

  const row = (x: TaskView) => {
    const time = timeOn(x, r.target);
    const old = x.planDate ?? x.dueLocalDate;
    const late = old !== null && old < r.date && !isOfDay(x, r.date) && !isOfDay(x, r.target);
    const details = [
      ...(time ? [time] : late ? [dueLabel(old, null, today, locale, t)] : []),
      ...(x.priority < 4 ? [`P${x.priority}`] : []),
      ...(x.estimateMin ? [formatMinutes(x.estimateMin, t)] : []),
    ];
    return (
      <li key={x.id} className="flex min-h-11 items-center gap-3">
        <TaskCheck
          square
          done={isPicked(x.id)}
          label={t("evening.pick", { title: x.title, date: day })}
          onClick={() => setChanged((m) => new Map(m).set(x.id, !isPicked(x.id)))}
        />
        <button
          type="button"
          onClick={() => tasks.open(x.id)}
          className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg text-left"
        >
          <span className="t-task font-normal break-words">{x.title}</span>
          {details.length > 0 && (
            <span className="t-caption text-on-surface-muted tabular-nums">
              {details.join(" · ")}
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <section
      ref={card}
      aria-label={t("evening.card", { date: day })}
      className="flex flex-col gap-4 rounded-3xl bg-proposal p-4.5"
    >
      <h3 className="t-title">{longDate(r.target, locale)}</h3>
      <Group
        title={t(r.target === today ? "evening.today" : "evening.tomorrow")}
        count={r.tomorrow.length}
        action={
          <button
            type="button"
            disabled={readOnly}
            onClick={() => tasks.quick(undefined, { planDate: r.target })}
            className="t-label inline-flex h-10 items-center gap-1.5 text-accent disabled:opacity-50 touch:h-11"
          >
            <Icon name="add" size={18} />
            {t("evening.addTask")}
          </button>
        }
      >
        {r.workout && (
          <li className="flex min-h-11 items-center gap-3">
            <span className="flex size-6 items-center justify-center">
              <Icon name="fitness_center" size={20} className="text-on-surface-muted" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="t-task font-normal">{r.workout.label ?? t("evening.workout")}</span>
              <span className="t-caption text-on-surface-muted tabular-nums">
                {r.workout.start}–{r.workout.end}
              </span>
            </span>
          </li>
        )}
        {r.tomorrow.map(row)}
        {r.tomorrow.length === 0 && !r.workout && (
          <li className="t-body text-on-surface-muted">
            {t("evening.say.nothing", {
              day: t(r.target === today ? "evening.day.today" : "evening.day.tomorrow"),
            })}
          </li>
        )}
      </Group>
      {r.left.length > 0 && (
        <Group title={t("evening.left")} count={r.left.length}>
          {r.left.map(row)}
        </Group>
      )}
      {r.inbox.length + notesCount > 0 && (
        <Group title={t("evening.inbox")} count={r.inbox.length}>
          {inbox.map(row)}
          {inbox.length < r.inbox.length && (
            <li>
              <button
                type="button"
                onClick={() => setAllInbox(true)}
                className="t-label h-10 text-on-surface-variant transition-state hover:text-on-surface touch:h-11"
              >
                {t("evening.more", { n: r.inbox.length - inbox.length })}
              </button>
            </li>
          )}
          {notesCount > 0 && (
            <li>
              <button
                type="button"
                onClick={() => notes.openFolder(INBOX_FOLDER)}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left text-on-surface-variant transition-state hover:text-on-surface"
              >
                <span className="flex size-6 shrink-0 items-center justify-center">
                  <Icon name="description" size={20} className="text-on-surface-muted" />
                </span>
                <span className="t-task flex-1 font-normal">
                  {t("evening.notes", { n: notesCount })}
                </span>
                <Icon name="chevron_right" size={20} className="shrink-0 text-on-surface-muted" />
              </button>
            </li>
          )}
        </Group>
      )}
      <div className="flex flex-col gap-3">
        <p className="t-meta font-normal text-on-surface-variant">
          {t("evening.picked", { n: picked.length, time: formatMinutes(minutes, t) })}
          {r.capacityMin > 0 && minutes > r.capacityMin && (
            <span className="block text-danger">
              {t("evening.over", { time: formatMinutes(r.capacityMin, t) })}
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <ActionButton
            tone="accent"
            disabled={busy || readOnly || every.length === 0}
            onClick={() => void apply()}
          >
            {t("evening.apply")}
          </ActionButton>
          <ActionButton
            tone="quiet"
            disabled={busy || readOnly || agent.pending[threadId] !== undefined}
            onClick={() =>
              void agent.send({
                threadId,
                text: t("evening.askPrompt", { date: day }),
                context: [],
              })
            }
          >
            {t("evening.ask")}
          </ActionButton>
        </div>
      </div>
    </section>
  );
}

function Group({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h4 id={id} className="t-label text-on-surface-variant">
          {title} {count > 0 && <span className="text-on-surface-muted">{count}</span>}
        </h4>
        {action}
      </div>
      <ul aria-labelledby={id} className="flex flex-col">
        {children}
      </ul>
    </div>
  );
}

/** Причини, з яких планер сам додає задачу у вільний час. */
const AUTO = new Set(["p1", "due_soon", "priority"]);
const byAgent = (x: PlanItem) => x.reasons.some((r) => AUTO.has(r));

/** Складений план: години, що не вмістилось, «Змінити». */
function EveningPlan({ target, onChange }: { target: string; onChange(): void }) {
  const { t, locale } = useI18n();
  const { readOnly } = useWorkspace();
  const tasks = useTaskActions();
  const plan = useCommand<DayPlanResult>("ws.day.plan", { date: target });
  if (plan.status === "error") {
    return <ErrorCard title={t("evening.error")} message={plan.message} onRetry={plan.retry} />;
  }
  const p = plan.data;
  if (!p) return <Skeleton className="h-40 rounded-3xl" />;
  const gym = p.blocks.find((b) => b.kind === "gym");
  const rows = [
    ...p.items.map((x) => ({
      key: `${x.taskId}:${x.start}`,
      start: x.start,
      title: x.title,
      auto: byAgent(x),
      taskId: x.taskId as string | null,
    })),
    ...(gym
      ? [
          {
            key: "gym",
            start: gym.start,
            title: gym.label ?? t("evening.workout"),
            auto: false,
            taskId: null,
          },
        ]
      : []),
  ].sort((a, b) => a.start.localeCompare(b.start));
  return (
    <section
      aria-label={t("evening.card", { date: dayMonth(target, locale) })}
      className="flex flex-col gap-3 rounded-3xl bg-surface p-4.5"
    >
      <h3 className="t-title">{longDate(target, locale)}</h3>
      {rows.length === 0 ? (
        <p className="t-body text-on-surface-muted">{t("evening.empty")}</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((x) => (
            <li key={x.key}>
              <button
                type="button"
                disabled={x.taskId === null}
                onClick={() => x.taskId && tasks.open(x.taskId)}
                className="flex min-h-11 w-full items-baseline gap-3.5 py-2 text-left"
              >
                <span className="t-label w-11 shrink-0 text-on-surface-muted tabular-nums">
                  {x.start}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="t-task font-normal break-words">{x.title}</span>
                  {x.auto && (
                    <span className="t-caption text-on-surface-muted">{t("evening.auto")}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {p.overflow.length > 0 && (
        <p className="t-meta font-normal text-on-surface-variant">
          {t("evening.unfit", { titles: p.overflow.map((x) => x.title).join(", ") })}
        </p>
      )}
      <ActionButton tone="quiet" className="self-start" disabled={readOnly} onClick={onChange}>
        {t("evening.change")}
      </ActionButton>
    </section>
  );
}
