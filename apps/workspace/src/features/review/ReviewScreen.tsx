import { cn, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import {
  addDays,
  type ReviewApps,
  type ReviewPeriod,
  type ReviewSummary,
  startOfWeek,
  type TaskView,
} from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { noteTitleFrom } from "../../shared/agentFormat";
import { useArchiveCount } from "../../shared/archiveToday";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { money, monthLabel, rangeLabel, todayLocal, weekdayShort } from "../../shared/format";
import { useNotesActions } from "../../shared/notes";
import { type ReviewText, reviewStore, splitNext } from "../../shared/reviewText";
import { Say, type SayState, useSay } from "../../shared/Say";
import { counted } from "../../shared/sayText";
import { formatMinutes } from "../../shared/timer";
import {
  ActionButton,
  AgentMark,
  Empty,
  ErrorCard,
  Pills,
  SectionTitle,
  Segments,
  useTaskActions,
} from "../../shared/ui";
import { ReviewTitle } from "./ReviewTitle";

export function ReviewScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const [period, setPeriod] = useState<ReviewPeriod>("week");
  /** День усередині минулого періоду; `null` — поточний період. */
  const [date, setDate] = useState<string | null>(null);
  /** Огляди агента (`period:from`), змінені з відкриття екрана; решта — у `reviewStore`. */
  const [texts, setTexts] = useState<Record<string, ReviewText>>({});
  const agent = useAgentUi();
  const { readOnly } = useWorkspace();
  const today = todayLocal();
  const input = { period, ...(date ? { date } : {}) };
  const q = useCommand<ReviewSummary>("ws.review.summary", input);
  const expanded = layout === "expanded";
  const r = q.data;
  const meta = r
    ? period === "month"
      ? monthLabel(r.from, locale)
      : rangeLabel(r.from, r.to, locale)
    : undefined;

  const segment = (
    <Pills
      label={t("review.period")}
      value={period}
      onChange={(p) => {
        setPeriod(p);
        setDate(null);
      }}
      options={(["day", "week", "month"] as const).map((p) => ({
        value: p,
        label: t(`review.${p}`),
      }))}
    />
  );

  const arrows = (
    <span className="flex">
      <IconButton
        icon="chevron_left"
        className="rounded-full"
        label={t("review.prev")}
        disabled={!r}
        onClick={() => r && setDate(r.previous.from)}
      />
      <IconButton
        icon="chevron_right"
        className="rounded-full"
        label={t("review.following")}
        disabled={!r || r.to >= today}
        onClick={() => {
          if (r) setDate(addDays(r.to, 1));
        }}
      />
    </span>
  );
  // У вихідні планують уже наступний тиждень.
  const monday = startOfWeek(addDays(today, 2));
  const planWeek = () =>
    void agent.planWeek(monday, addDays(monday, 6), rangeLabel(monday, addDays(monday, 6), locale));

  const key = r ? `${r.period}:${r.from}` : "";
  const review = texts[key] ?? reviewStore.get(key);
  const setReview = (next: ReviewText) => {
    reviewStore.set(key, next);
    setTexts((x) => ({ ...x, [key]: next }));
  };
  const quiet = !r || isEmpty(r);
  const say = useSay("review", quiet || review ? null : key);
  const { asking, error, ask } = useAsk(r, meta ?? "", (text) => setReview({ text, added: [] }));

  let body: ReactNode;
  if (q.status === "error") {
    body = <ErrorCard title={t("review.error")} message={q.message} onRetry={q.retry} />;
  } else if (!r) {
    body = (
      <div className="grid gap-4 expanded:grid-cols-3" aria-busy>
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl expanded:col-span-2" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  } else if (quiet) {
    body = (
      <div className="flex flex-col gap-4 pb-6">
        <Empty
          icon="bar_chart"
          title={t("review.empty")}
          action={
            <ActionButton icon="auto_fix_high" onClick={planWeek}>
              {t("review.planWeek")}
            </ActionButton>
          }
        />
        <OtherApps r={r} />
      </div>
    );
  } else {
    const split = review && splitNext(review.text);
    const insights = (
      <Insights
        range={meta ?? ""}
        text={review?.text ?? null}
        body={split?.body ?? null}
        asking={asking}
        error={error}
        // Поки «Попросити огляд» каже Іскра, другої такої кнопки на екрані немає.
        offered={say.visible}
        onAsk={ask}
        onPlanWeek={planWeek}
      />
    );
    const chart = <DoneChart r={r} today={today} />;
    const focus = <Focus r={r} />;
    const streak = <Streak r={r} />;
    const other = <OtherApps r={r} />;
    const next = split && (
      <Next
        steps={split.steps}
        added={review?.added ?? []}
        onAdded={(title) => review && setReview({ ...review, added: [...review.added, title] })}
      />
    );
    const offer = (
      <ReviewSay state={say} period={r.period} busy={asking} disabled={readOnly} onAsk={ask} />
    );
    if (layout === "compact") {
      body = (
        <div className="flex flex-col pb-4">
          {chart}
          {insights}
          {next}
          {focus}
          {streak}
          {other}
          {offer}
        </div>
      );
    } else {
      body = (
        <div
          className={cn(
            "grid items-start",
            expanded
              ? "grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-12"
              : "grid-cols-2 gap-7 pb-4",
          )}
        >
          <div className="flex flex-col gap-2">
            {offer}
            {chart}
            {insights}
            {next}
          </div>
          <div className="flex flex-col">
            {focus}
            {streak}
            {other}
          </div>
        </div>
      );
    }
  }

  return (
    <ScreenShell
      header={{
        heading: <ReviewTitle value="period" />,
        plain: true,
        large: true,
        meta: meta && (
          <span className="t-body tracking-normal text-on-surface-muted normal-case">{meta}</span>
        ),
        actions: arrows,
      }}
      primary={
        <div className="flex flex-col gap-4">
          {segment}
          {body}
        </div>
      }
    />
  );
}

const isEmpty = (r: ReviewSummary) => r.planned === 0 && r.done === 0 && r.focusMinutes === 0;

/** «Попросити огляд»: текст агента за період (розмова «Огляди»). */
function useAsk(r: ReviewSummary | undefined, range: string, onText: (text: string) => void) {
  const agent = useAgentUi();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async () => {
    if (!r) return;
    setAsking(true);
    setError(null);
    const out = await agent.askReview(r, range);
    setAsking(false);
    if (out.ok) onText(out.result.reply.text);
    else if (out.error) setError(out.error.message);
  };
  return { asking, error, ask: () => void ask() };
}

function ReviewSay({
  state,
  period,
  busy,
  disabled,
  onAsk,
}: {
  state: SayState;
  period: ReviewPeriod;
  busy: boolean;
  disabled: boolean;
  onAsk(): void;
}) {
  const { t } = useI18n();
  return (
    <Say
      state={state}
      text={t("say.review", { period: t(`agent.period.${period}`) })}
      action={{
        label: t("review.ask"),
        busy,
        disabled,
        run: () => {
          // Відповідь з'явиться на екрані, тож бульбашка своє сказала.
          state.close();
          onAsk();
        },
      }}
      later={t("say.notNow")}
    />
  );
}

/**
 * «Висновки»: текст агента прямо на екрані; «Зберегти як нотатку» — дія користувача:
 * `notes.create` у теці «Огляди».
 */
function Insights({
  range,
  text,
  body,
  asking,
  error,
  offered,
  onAsk,
  onPlanWeek,
}: {
  range: string;
  /** Повний текст агента — для нотатки. */
  text: string | null;
  /** Той самий текст без «Що далі» (воно окремо). */
  body: string | null;
  asking: boolean;
  error: string | null;
  /** «Попросити огляд» уже пропонує бульбашка Іскри. */
  offered: boolean;
  onAsk(): void;
  onPlanWeek(): void;
}) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const notes = useNotesActions();
  const { mutate, readOnly } = useWorkspace();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!text) return;
    setSaving(true);
    try {
      const n = await mutate<{ path: string; title: string }>("notes.create", {
        folder: REVIEW_FOLDER,
        title: noteTitleFrom(t("review.noteTitle", { range }), t("review.title")),
        body: text,
        tags: ["огляд"],
      });
      agent.notice(t("review.saved"), {
        label: t("agent.open"),
        run: () => notes.openNote(n.path),
      });
    } catch (e) {
      console.error("workspace: saving the review note failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section>
      <SectionTitle
        title={
          <span className="flex items-center gap-2">
            <AgentMark size={18} />
            {t("review.insights")}
          </span>
        }
      />
      <div aria-live="polite" className="t-body">
        {asking ? (
          <p aria-busy>{t("review.asking")}</p>
        ) : error ? (
          <p role="alert">{t("review.askFailed", { message: error })}</p>
        ) : body ? (
          <p className="whitespace-pre-wrap">{body.replace(/\*\*/g, "")}</p>
        ) : (
          <p className="text-on-surface-muted">{t("review.placeholder")}</p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {text && (
          <ActionButton
            tone="accent"
            icon="description"
            disabled={saving || readOnly}
            onClick={() => void save()}
          >
            {t("review.saveNote")}
          </ActionButton>
        )}
        {!offered && (
          <ActionButton
            icon={error || text ? "refresh" : undefined}
            disabled={asking || readOnly}
            onClick={onAsk}
          >
            {t("review.ask")}
          </ActionButton>
        )}
        <ActionButton disabled={readOnly} onClick={onPlanWeek}>
          {t("review.planWeek")}
        </ActionButton>
      </div>
    </section>
  );
}

/** Тека оглядів агента у сховищі нотаток (SCREENS §12). */
const REVIEW_FOLDER = "Огляди";

/** Один квадрат — одна запланована задача, синій — виконана. */
function DoneChart({ r, today }: { r: ReviewSummary; today: string }) {
  const { t, locale } = useI18n();
  const month = r.period === "month";
  const delta = r.change.done.delta;
  const label = (date: string, i: number) =>
    month ? (i % 5 === 0 ? String(Number(date.slice(8))) : "") : weekdayShort(date, locale);
  return (
    <section aria-label={t("review.chart")}>
      <p className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="t-count">{r.plannedDone}</span>
        <span className="t-pair text-on-surface-variant">
          {counted("review.of", r.planned, locale, t)}
        </span>
      </p>
      <p className="t-body mt-1 text-on-surface-muted tabular-nums">
        {t("review.vsPrev", {
          sign: delta > 0 ? "+" : delta < 0 ? "−" : "",
          delta: Math.abs(delta),
        })}
      </p>
      {r.period === "day" ? (
        <Segments
          done={r.plannedDone}
          total={r.planned}
          label={t("review.chart")}
          className="my-4"
        />
      ) : (
        <div aria-hidden="true" className={cn("mt-4 flex h-40", month ? "gap-1" : "gap-2")}>
          {r.days.map((d, i) => (
            <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <div className="flex min-h-0 w-full flex-1 flex-col-reverse gap-0.75">
                {Array.from({ length: d.planned }, (_, n) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: однакові квадрати
                    key={n}
                    className={cn(
                      "max-h-(--ws-square-h) min-h-0 flex-1 rounded-sm",
                      n < d.plannedDone ? "bg-accent" : "bg-segment",
                    )}
                  />
                ))}
              </div>
              <span
                className={cn(
                  "t-label h-5 font-normal whitespace-nowrap",
                  d.date === today ? "text-on-surface" : "text-on-surface-muted",
                )}
              >
                {label(d.date, i)}
              </span>
            </div>
          ))}
        </div>
      )}
      <table className="sr-only">
        <caption>{t("review.table")}</caption>
        <thead>
          <tr>
            <th>{t("review.col.day")}</th>
            <th>{t("review.col.planned")}</th>
            <th>{t("review.col.done")}</th>
          </tr>
        </thead>
        <tbody>
          {r.days.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{d.planned}</td>
              <td>{d.plannedDone}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Focus({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  const max = Math.max(1, ...r.focus.map((f) => f.minutes));
  return (
    <section>
      <SectionTitle title={t("review.focusIn", { time: formatMinutes(r.focusMinutes, t) })} />
      {r.focus.length === 0 ? (
        <p className="t-body text-on-surface-muted">{t("review.focusEmpty")}</p>
      ) : (
        <ul className="flex flex-col">
          {r.focus.map((f) => (
            <li key={f.projectId ?? "inbox"} className="flex flex-col gap-1.5 py-2">
              <span className="flex items-baseline justify-between gap-3">
                <span className="t-task truncate">{f.name ?? t("inbox")}</span>
                <span className="t-body shrink-0 text-on-surface-variant tabular-nums">
                  {f.minutes > 0
                    ? formatMinutes(f.minutes, t)
                    : t("review.focusDone", { n: f.done })}
                </span>
              </span>
              <span className="h-(--ws-seg-h) overflow-hidden rounded-full bg-segment">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${(f.minutes / max) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Streak({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  return (
    <section>
      <SectionTitle title={t("review.streak")} />
      <p className="t-body text-on-surface-muted">
        <span className="font-medium text-on-surface">
          {t("review.streakDays", { n: r.streak })}
        </span>{" "}
        {t("review.streakText")}
      </p>
    </section>
  );
}

const APPS = ["finance", "sport", "study", "archive"] as const;

function OtherApps({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  const apps = useCommand<ReviewApps>("ws.review.apps", { period: r.period, date: r.from }).data;
  const saved = useArchiveCount(r.from, r.to);
  const values: Record<(typeof APPS)[number], string | null> = {
    finance: apps?.finance ? money(apps.finance.spentMinor, apps.finance.currency) : null,
    sport: apps?.sport ? String(apps.sport.workouts) : null,
    study: apps?.study ? formatMinutes(apps.study.minutes, t) : null,
    archive: saved === null ? null : String(saved),
  };
  return (
    <section>
      <SectionTitle title={t("review.other")} />
      <ul className="flex flex-col">
        {APPS.map((key) => {
          const value = values[key];
          return (
            <li key={key} className="flex items-baseline justify-between gap-4 py-2">
              <span className="t-task">{t(`apps.${key}`)}</span>
              <span className="t-body text-right text-on-surface-muted tabular-nums">
                {value === null ? (
                  t("review.noData")
                ) : (
                  <>
                    <span className="text-on-surface">{value}</span> {t(`review.app.${key}`)}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** «Що далі»: кроки з огляду агента; «+ Задача» — дія користувача, задача йде у «Вхідні». */
function Next({
  steps,
  added,
  onAdded,
}: {
  steps: string[];
  added: string[];
  onAdded(title: string): void;
}) {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const tasks = useTaskActions();
  const [busy, setBusy] = useState(false);
  const add = async (title: string) => {
    setBusy(true);
    try {
      const task = await mutate<TaskView>("ws.task.add", { title });
      onAdded(title);
      agent.notice(t("review.addedToast"), {
        label: t("agent.open"),
        run: () => tasks.open(task.id),
      });
    } catch (e) {
      console.error("workspace: adding a task from the review failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <SectionTitle title={t("review.next")} />
      {steps.length === 0 ? (
        <p className="t-body text-on-surface-muted">{t("review.nextNone")}</p>
      ) : (
        <ul className="flex flex-col">
          {steps.map((title) => (
            <li key={title} className="flex min-h-13 items-center gap-3 py-1">
              <span className="t-body min-w-0 flex-1 break-words">{title}</span>
              {added.includes(title) ? (
                <span className="t-meta shrink-0 text-on-surface-muted">{t("review.added")}</span>
              ) : (
                <ActionButton
                  tone="dark"
                  icon="add"
                  aria-label={t("review.addTaskLabel", { title })}
                  disabled={busy || readOnly}
                  onClick={() => void add(title)}
                >
                  {t("review.addTask")}
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
