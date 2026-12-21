import { cn, ScreenShell, SegmentedControl, Skeleton, useLayoutClass } from "@study/ui";
import type { ReviewPeriod, ReviewSummary } from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { noteTitleFrom } from "../../shared/agentFormat";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dayMonth, monthLabel, rangeLabel, weekdayShort } from "../../shared/format";
import { useNotesActions } from "../../shared/notes";
import { formatMinutes } from "../../shared/timer";
import { ActionButton, AgentMark, Empty, ErrorCard } from "../../shared/ui";
import { ReviewSwitch } from "./ReviewSwitch";

export function ReviewScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const [period, setPeriod] = useState<ReviewPeriod>("week");
  /** Тексти агента за період (`period:from`) — лишаються при перемиканні періодів. */
  const [texts, setTexts] = useState<Record<string, string>>({});
  const q = useCommand<ReviewSummary>("ws.review.summary", { period });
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
      onChange={setPeriod}
      options={(["day", "week", "month"] as const).map((p) => ({
        value: p,
        label: t(`review.${p}`),
      }))}
    />
  );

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
      <Empty
        icon="bar_chart"
        title={t("review.empty")}
        action={
          <ActionButton disabled>
            {t("review.planWeek")} · {t("common.soon")}
          </ActionButton>
        }
      />
    );
  } else {
    const key = `${r.period}:${r.from}`;
    const hero = (
      <Hero
        r={r}
        range={meta ?? ""}
        showPlan={expanded}
        text={texts[key] ?? null}
        onText={(text) => setTexts((x) => ({ ...x, [key]: text }))}
      />
    );
    const chart = <DoneChart r={r} />;
    const focus = <Focus r={r} />;
    const streak = <Streak r={r} />;
    const other = <OtherApps />;
    const next = <Next />;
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
            {segment}
            <ReviewSwitch value="period" />
          </>
        ) : undefined,
      }}
      primary={
        <div className="flex flex-col gap-4">
          {!expanded && <ReviewSwitch value="period" block />}
          {!expanded && segment}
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
  showPlan,
  text,
  onText,
}: {
  r: ReviewSummary;
  range: string;
  showPlan: boolean;
  text: string | null;
  onText(text: string): void;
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
    const out = await agent.askReview(r.period, range);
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
        ) : text ? (
          <p className="t-body whitespace-pre-wrap text-on-hero">{text.replace(/\*\*/g, "")}</p>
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
        {showPlan && (
          <ActionButton tone="dark" disabled title={t("common.soon")}>
            {t("review.planWeek")}
          </ActionButton>
        )}
        <ActionButton
          tone="dark"
          icon={error ? "refresh" : "auto_awesome"}
          disabled={asking || readOnly}
          onClick={() => void ask()}
        >
          {t("review.ask")}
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

function OtherApps() {
  const { t } = useI18n();
  return (
    <Card title={t("review.other")}>
      <ul className="mt-3 grid grid-cols-2 gap-3">
        {APPS.map((a) => (
          <li key={a.key} className="flex flex-col gap-1 rounded-xl bg-bg p-3">
            <span className="t-meta flex items-center gap-2">
              <span aria-hidden="true" className={cn("size-2 rounded-full", a.dot)} />
              {t(`apps.${a.key}`)}
            </span>
            <span className="t-big text-on-surface-muted">—</span>
            <span className="t-caption text-on-surface-muted">{t("common.soon")}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Next() {
  const { t } = useI18n();
  return (
    <Card title={t("review.next")}>
      <p className="t-body mt-3 text-on-surface-muted">{t("review.nextSoon")}</p>
    </Card>
  );
}
