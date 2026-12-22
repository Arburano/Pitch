import { cn, IconButton, ScreenShell, SegmentedControl, Skeleton, useLayoutClass } from "@study/ui";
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
import {
  dayMonth,
  money,
  monthLabel,
  rangeLabel,
  todayLocal,
  weekdayShort,
} from "../../shared/format";
import { useNotesActions } from "../../shared/notes";
import { type ReviewText, reviewStore, splitNext } from "../../shared/reviewText";
import { formatMinutes } from "../../shared/timer";
import { ActionButton, AgentMark, Empty, ErrorCard, useTaskActions } from "../../shared/ui";
import { ReviewSwitch } from "./ReviewSwitch";

export function ReviewScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const [period, setPeriod] = useState<ReviewPeriod>("week");
  /** День усередині минулого періоду; `null` — поточний період. */
  const [date, setDate] = useState<string | null>(null);
  /** Огляди агента (`period:from`), змінені з відкриття екрана; решта — у `reviewStore`. */
  const [texts, setTexts] = useState<Record<string, ReviewText>>({});
  const agent = useAgentUi();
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
    <SegmentedControl
      block={!expanded}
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
        label={t("review.prev")}
        disabled={!r}
        onClick={() => r && setDate(r.previous.from)}
      />
      <IconButton
        icon="chevron_right"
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
  } else if (r.planned === 0 && r.done === 0 && r.focusMinutes === 0) {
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
    const key = `${r.period}:${r.from}`;
    const review = texts[key] ?? reviewStore.get(key);
    const setReview = (next: ReviewText) => {
      reviewStore.set(key, next);
      setTexts((x) => ({ ...x, [key]: next }));
    };
    const split = review && splitNext(review.text);
    const hero = (
      <Hero
        r={r}
        range={meta ?? ""}
        text={review?.text ?? null}
        body={split?.body ?? null}
        onText={(text) => setReview({ text, added: [] })}
        onPlanWeek={planWeek}
      />
    );
    const chart = <DoneChart r={r} />;
    const focus = <Focus r={r} />;
    const streak = <Streak r={r} />;
    const other = <OtherApps r={r} />;
    const next = (
      <Next
        steps={split?.steps ?? null}
        added={review?.added ?? []}
        onAdded={(title) => review && setReview({ ...review, added: [...review.added, title] })}
      />
    );
    if (expanded) {
      body = (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-5">
          <div className="row-span-2 flex">{hero}</div>
          <div className="col-span-2">{chart}</div>
          {focus}
          {other}
          {streak}
          <div className="col-span-2">{next}</div>
        </div>
      );
    } else if (layout === "compact-landscape" || layout === "medium") {
      body = (
        <div className="grid grid-cols-2 items-start gap-4">
          <div className="sticky top-4">{hero}</div>
          <div className="flex flex-col gap-4">
            {chart}
            {focus}
            {streak}
            {other}
            {next}
          </div>
        </div>
      );
    } else {
      body = (
        <div className="flex flex-col gap-4 pb-6">
          {hero}
          {chart}
          {focus}
          {streak}
          {other}
          {next}
        </div>
      );
    }
  }

  return (
    <ScreenShell
      header={{
        title: t("review.title"),
        large: true,
        meta: meta && (
          <span className="t-label font-normal tracking-normal text-on-surface-variant normal-case">
            {meta}
          </span>
        ),
        actions: expanded ? (
          <>
            {arrows}
            {segment}
            <ReviewSwitch value="period" />
          </>
        ) : undefined,
      }}
      primary={
        <div className="flex flex-col gap-4">
          {!expanded && <ReviewSwitch value="period" block />}
          {!expanded && (
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">{segment}</div>
              {arrows}
            </div>
          )}
          {body}
        </div>
      }
    />
  );
}

function Card({
  title,
  aside,
  children,
  className,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex h-full flex-col rounded-2xl bg-surface p-5", className)}>
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-3">
          {title && <h2 className="t-task font-semibold">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Hero огляду: «Попросити огляд» — текст агента за період (розмова «Огляди») прямо в картці;
 * «Зберегти як нотатку» — дія користувача: `notes.create` у теці «Огляди».
 */
function Hero({
  r,
  range,
  text,
  body,
  onText,
  onPlanWeek,
}: {
  r: ReviewSummary;
  range: string;
  /** Повний текст агента — для нотатки. */
  text: string | null;
  /** Той самий текст без «Що далі» (воно в окремій картці). */
  body: string | null;
  onText(text: string): void;
  onPlanWeek(): void;
}) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const notes = useNotesActions();
  const { mutate, readOnly } = useWorkspace();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ask = async () => {
    setAsking(true);
    setError(null);
    const out = await agent.askReview(r, range);
    setAsking(false);
    if (out.ok) onText(out.result.reply.text);
    else if (out.error) setError(out.error.message);
  };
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
    <section className="bg-brief flex w-full flex-col gap-3 rounded-3xl p-5">
      <div className="t-meta flex items-center gap-2.5 tracking-wide text-on-hero-muted uppercase">
        <AgentMark ghost small />
        {t("review.agentLabel")}
      </div>
      <p className="t-task text-on-hero">
        {t("review.summary", { done: r.plannedDone, planned: r.planned })}
      </p>
      <div aria-live="polite" className="flex flex-col gap-2">
        {asking ? (
          <p className="t-body flex items-center gap-2 text-on-hero-muted" aria-busy>
            <span className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <i key={i} className="typing-dot size-1.5 rounded-full bg-on-surface-variant" />
              ))}
            </span>
            {t("review.asking")}
          </p>
        ) : error ? (
          <p role="alert" className="t-body text-on-hero">
            {t("review.askFailed", { message: error })}
          </p>
        ) : body ? (
          <p className="t-body whitespace-pre-wrap text-on-hero">{body.replace(/\*\*/g, "")}</p>
        ) : (
          <p className="t-body text-on-hero-muted">{t("review.placeholder")}</p>
        )}
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-2">
        <ActionButton
          tone="accent"
          icon="description"
          disabled={!text || saving || readOnly}
          onClick={() => void save()}
        >
          {t("review.saveNote")}
        </ActionButton>
        <ActionButton
          tone="dark"
          icon={error ? "refresh" : "auto_awesome"}
          disabled={asking || readOnly}
          onClick={() => void ask()}
        >
          {t("review.ask")}
        </ActionButton>
        <ActionButton tone="dark" icon="auto_fix_high" disabled={readOnly} onClick={onPlanWeek}>
          {t("review.planWeek")}
        </ActionButton>
      </div>
    </section>
  );
}

/** Тека оглядів агента у сховищі нотаток (SCREENS §12). */
const REVIEW_FOLDER = "Огляди";

function DoneChart({ r }: { r: ReviewSummary }) {
  const { t, locale } = useI18n();
  const max = Math.max(1, ...r.days.map((d) => Math.max(d.planned, d.plannedDone)));
  const month = r.period === "month";
  const delta = r.change.done.delta;
  const label = (date: string, i: number) =>
    r.period === "day"
      ? dayMonth(date, locale)
      : month
        ? i % 5 === 0
          ? String(Number(date.slice(8)))
          : ""
        : weekdayShort(date, locale);
  return (
    <Card
      title={t("review.chart")}
      aside={
        <span className="t-meta text-on-surface-variant tabular-nums">
          {t("review.vsPrev", { sign: delta > 0 ? "+" : "", delta })}
        </span>
      }
    >
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="flex items-baseline gap-1.5">
          <span className="t-hero-num">{r.plannedDone}</span>
          <span className="t-title text-on-surface-variant">/ {r.planned}</span>
        </p>
        {r.rate !== null && <span className="t-label text-accent tabular-nums">▲ {r.rate} %</span>}
      </div>
      <div aria-hidden="true" className={cn("mt-4 flex h-32 items-end", month ? "gap-1" : "gap-3")}>
        {r.days.map((d, i) => (
          <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
            <div className="relative w-full max-w-7 flex-1">
              <div
                className="absolute inset-x-0 bottom-0 rounded-md bg-surface-high"
                style={{ height: `${(d.planned / max) * 100}%` }}
              />
              <div
                className="bg-bar-done absolute inset-x-0 bottom-0 rounded-md"
                style={{ height: `${(d.plannedDone / max) * 100}%` }}
              />
            </div>
            <span className="t-caption h-4 text-on-surface-muted">{label(d.date, i)}</span>
          </div>
        ))}
      </div>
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
    </Card>
  );
}

function Focus({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  const max = Math.max(1, ...r.focus.map((f) => f.minutes));
  return (
    <Card
      title={t("review.focus")}
      aside={<span className="t-meta text-on-surface-muted">{t("review.focusUnit")}</span>}
    >
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span className="t-big">{formatMinutes(r.focusMinutes, t)}</span>
        <span className="t-meta text-on-surface-muted">{t("review.focusTotal")}</span>
      </p>
      {r.focus.length === 0 ? (
        <p className="t-body mt-3 text-on-surface-muted">{t("review.focusEmpty")}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-3">
          {r.focus.map((f) => (
            <li
              key={f.projectId ?? "inbox"}
              className="t-label grid grid-cols-[minmax(0,6fr)_minmax(0,4fr)_auto] items-center gap-2.5 font-normal"
            >
              <span className="truncate text-on-surface-variant">{f.name ?? t("inbox")}</span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-high">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${(f.minutes / max) * 100}%` }}
                />
              </span>
              <span className="flex min-w-16 flex-col items-end">
                <b className="t-meta font-semibold whitespace-nowrap tabular-nums">
                  {formatMinutes(f.minutes, t)}
                </b>
                <span className="t-caption whitespace-nowrap text-on-surface-muted tabular-nums">
                  {t("review.focusDone", { n: f.done })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Streak({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  return (
    <Card title={t("review.streak")}>
      <p className="mt-3 flex items-baseline gap-2">
        <span className="t-hero-num">{t("review.streakDays", { n: r.streak })}</span>
      </p>
      <p className="t-meta text-on-surface-muted">{t("review.streakText")}</p>
      <div aria-hidden="true" className="mt-4 flex flex-wrap gap-1.5">
        {Array.from({ length: Math.min(r.streak, 21) }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: однакові клітинки серії
          <span key={i} className="h-6 w-3.5 rounded-sm bg-accent" />
        ))}
      </div>
    </Card>
  );
}

const APPS = [
  { key: "finance", dot: "dot-finance" },
  { key: "sport", dot: "dot-sport" },
  { key: "study", dot: "dot-study" },
  { key: "archive", dot: "dot-archive" },
] as const;

function OtherApps({ r }: { r: ReviewSummary }) {
  const { t } = useI18n();
  const apps = useCommand<ReviewApps>("ws.review.apps", { period: r.period, date: r.from }).data;
  const saved = useArchiveCount(r.from, r.to);
  const values: Record<(typeof APPS)[number]["key"], string | null> = {
    finance: apps?.finance ? money(apps.finance.spentMinor, apps.finance.currency) : null,
    sport: apps?.sport ? String(apps.sport.workouts) : null,
    study: apps?.study ? formatMinutes(apps.study.minutes, t) : null,
    archive: saved === null ? null : String(saved),
  };
  return (
    <Card title={t("review.other")}>
      <ul className="mt-3 grid grid-cols-2 gap-3">
        {APPS.map((a) => {
          const value = values[a.key];
          return (
            <li key={a.key} className="flex min-w-0 flex-col gap-1 rounded-xl bg-bg p-3">
              <span className="t-meta flex items-center gap-2">
                <span aria-hidden="true" className={cn("size-2 rounded-full", a.dot)} />
                {t(`apps.${a.key}`)}
              </span>
              <span
                className={cn(
                  "t-title break-words tabular-nums",
                  value === null && "text-on-surface-muted",
                )}
              >
                {value ?? "—"}
              </span>
              <span className="t-caption text-on-surface-muted">
                {t(value === null ? "review.noData" : `review.app.${a.key}`)}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** «Що далі»: кроки з огляду агента; «+ Задача» — дія користувача, задача йде у «Вхідні». */
function Next({
  steps,
  added,
  onAdded,
}: {
  /** `null` — огляду за період ще немає. */
  steps: string[] | null;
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
    <Card title={t("review.next")}>
      {!steps?.length ? (
        <p className="t-body mt-3 text-on-surface-muted">
          {t(steps ? "review.nextNone" : "review.nextHint")}
        </p>
      ) : (
        <ul className="mt-2 flex flex-col">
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
    </Card>
  );
}
