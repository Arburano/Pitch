import { formatMoney } from "@study/finance-module";
import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import {
  addDays,
  type FinanceToday,
  type ProjectWithStats,
  type ReviewSummary,
  type SportToday,
  type StudyToday,
  type TaskView,
  type TodayResult,
  type WeekDay,
} from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { type ArchiveToday, useArchiveToday } from "../../shared/archiveToday";
import { type Query, useCommand, useWorkspace } from "../../shared/data";
import {
  dayMonth,
  longDate,
  percent,
  rangeLabel,
  todayLocal,
  weekdayShort,
} from "../../shared/format";
import { LanguageToggle } from "../../shared/LanguageToggle";
import { formatDuration, formatMinutes } from "../../shared/timer";
import {
  ActionButton,
  AgentMark,
  Empty,
  ErrorCard,
  SectionTitle,
  TaskList,
  TaskRow,
  useTaskActions,
} from "../../shared/ui";
import { ViewSwitch } from "./ViewSwitch";

export function TodayScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const actions = useTaskActions();
  const agent = useAgentUi();
  const today = todayLocal();
  const data = useCommand<TodayResult>("ws.today", {});
  const week = useCommand<ReviewSummary>("ws.review.summary", { period: "week" });
  const day = useCommand<ReviewSummary>("ws.review.summary", { period: "day" });
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const names = new Map(projects.data?.map((p) => [p.id, p.name]));
  const expanded = layout === "expanded";

  const header = {
    title: t("today.title"),
    large: true,
    meta: (
      <span className="t-label font-normal text-on-surface-variant normal-case tracking-normal">
        {longDate(today, locale)}
      </span>
    ),
    actions: expanded ? (
      <>
        <ViewSwitch value="list" />
        <ActionButton tone="accent" icon="add" onClick={() => actions.quick()}>
          {t("today.newTask")}
        </ActionButton>
        <IconButton icon="settings" label={t("brief.settings")} onClick={agent.openSettings} />
      </>
    ) : (
      <>
        <LanguageToggle compact />
        <IconButton icon="settings" label={t("brief.settings")} onClick={agent.openSettings} />
      </>
    ),
  };

  const brief = <Brief data={data} />;
  const strip = <WeekStrip days={data.data?.week} today={today} />;
  const weekCard = <WeekCard week={week} focusMinutes={day.data?.focusMinutes} />;
  const signals = <Signals />;
  const groups = <Groups data={data} today={today} names={names} />;

  let body: ReactNode;
  if (expanded) {
    body = (
      <div className="flex flex-col gap-4">
        {brief}
        {strip}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] items-start gap-6">
          <div>{groups}</div>
          <div className="flex flex-col">
            <SectionTitle title={t("review.week")} />
            {weekCard}
            {signals}
          </div>
        </div>
      </div>
    );
  } else if (layout === "compact-landscape" || layout === "medium") {
    body = (
      <div className="grid grid-cols-2 items-start gap-6 pb-fab">
        <div className="flex flex-col gap-3">
          <ViewSwitch value="list" block />
          {brief}
          {strip}
          {weekCard}
        </div>
        <div>
          {groups}
          {signals}
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3 pb-fab">
        <ViewSwitch value="list" block />
        {brief}
        {strip}
        {weekCard}
        {groups}
        {signals}
      </div>
    );
  }
  return <ScreenShell header={header} primary={body} />;
}

function Brief({ data }: { data: Query<TodayResult> }) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const { readOnly } = useWorkspace();
  const [planning, setPlanning] = useState(false);
  const plan = async () => {
    setPlanning(true);
    try {
      await agent.planDay();
    } finally {
      setPlanning(false);
    }
  };
  return (
    <section aria-label={t("brief.label")} className="bg-brief rounded-3xl p-4 pr-5">
      <div className="t-meta flex items-center gap-2.5 text-on-hero-muted uppercase tracking-wide">
        <AgentMark ghost small />
        {t("brief.label")}
      </div>
      {data.data ? (
        <p className="t-task mt-2.5 text-on-hero">
          {t("brief.counts", {
            today: data.data.today.length,
            overdue: data.data.overdue.length,
            noDate: data.data.noDate.length,
          })}{" "}
          <span className="text-on-hero-muted">{t("brief.placeholder")}</span>
        </p>
      ) : (
        <Skeleton className="mt-3 h-12" />
      )}
      <div className="mt-3.5 flex items-center gap-2.5">
        <ActionButton
          tone="accent"
          icon="auto_fix_high"
          disabled={planning || readOnly}
          aria-busy={planning}
          onClick={() => void plan()}
        >
          {planning ? t("brief.planning") : t("brief.plan")}
        </ActionButton>
      </div>
    </section>
  );
}

function WeekStrip({ days, today }: { days: WeekDay[] | undefined; today: string }) {
  const { t, locale } = useI18n();
  if (!days) return <Skeleton className="h-20 rounded-2xl" />;
  return (
    <ol
      aria-label={t("week.strip")}
      className="grid grid-cols-7 rounded-2xl bg-surface px-1.5 pt-2.5 pb-3"
    >
      {days.map((d) => {
        const isToday = d.date === today;
        const load = Math.min(3, d.total);
        return (
          <li
            key={d.date}
            aria-label={t("week.dayLoad", { day: weekdayShort(d.date, locale), n: d.total })}
            aria-current={isToday ? "date" : undefined}
            className={cn(
              "t-caption flex flex-col items-center gap-1",
              isToday ? "text-on-surface" : "text-on-surface-muted",
            )}
          >
            <span>{weekdayShort(d.date, locale)}</span>
            <span
              className={cn(
                "t-label flex size-8.5 items-center justify-center rounded-full tabular-nums",
                isToday ? "bg-on-surface font-semibold text-bg" : "text-on-surface-variant",
              )}
            >
              {Number(d.date.slice(8))}
            </span>
            <span aria-hidden="true" className="flex h-1.5 gap-0.5">
              {[0, 1, 2].map((i) => (
                <i
                  key={i}
                  className={cn(
                    "size-1.25 rounded-full",
                    i < load ? "bg-accent" : "bg-surface-bright",
                  )}
                />
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function WeekCard({
  week,
  focusMinutes,
}: {
  week: Query<ReviewSummary>;
  focusMinutes: number | undefined;
}) {
  const { t, locale } = useI18n();
  if (week.status === "error") {
    return <ErrorCard title={t("review.error")} message={week.message} onRetry={week.retry} />;
  }
  if (!week.data) return <Skeleton className="h-20 rounded-2xl" />;
  const w = week.data;
  const pct = percent(w.plannedDone, w.planned);
  return (
    <section className="rounded-2xl bg-surface px-4 pt-3 pb-3.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="t-caption tracking-wide text-on-surface-muted uppercase">
          {t("week.card", { range: rangeLabel(w.from, w.to, locale) })}
        </h2>
        <a
          href={href({ tab: "review" })}
          className="t-label inline-flex items-center gap-0.5 text-accent touch:min-h-11"
        >
          {t("week.link")}
          <Icon name="chevron_right" size={18} />
        </a>
      </div>
      {w.planned === 0 ? (
        <p className="t-body mt-2 text-on-surface-variant">{t("week.empty")}</p>
      ) : (
        <div className="mt-2 flex items-center gap-2.5">
          <span className="t-big">
            {w.plannedDone}/{w.planned}
          </span>
          <span className="t-label font-normal text-on-surface-variant">{t("week.done")}</span>
          <span
            role="progressbar"
            aria-label={t("week.done")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct ?? 0}
            className="ml-1 h-2 flex-1 overflow-hidden rounded-full bg-surface-high"
          >
            <span
              className="block h-full rounded-full bg-accent"
              style={{ width: `${pct ?? 0}%` }}
            />
          </span>
          <b className="t-label text-accent tabular-nums">{pct} %</b>
        </div>
      )}
      {focusMinutes !== undefined && (
        <p className="t-meta mt-2 flex items-center gap-1.5 text-on-surface-variant">
          <Icon name="timer" size={16} className="text-on-surface-muted" />
          {t("today.focus", { time: formatMinutes(focusMinutes, t) })}
        </p>
      )}
    </section>
  );
}

function Groups({
  data,
  today,
  names,
}: {
  data: Query<TodayResult>;
  today: string;
  names: Map<string, string>;
}) {
  const { t } = useI18n();
  if (data.status === "error") {
    return <ErrorCard title={t("today.error")} message={data.message} onRetry={data.retry} />;
  }
  if (!data.data) {
    return (
      <div className="flex flex-col gap-3 pt-5" aria-busy>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    );
  }
  const d = data.data;
  const todayTasks = [...d.today, ...d.done.filter((x) => x.dueLocalDate === today)];
  const doneElsewhere = d.done.filter((x) => x.dueLocalDate !== today);
  const project = (task: TaskView) =>
    task.projectId ? (names.get(task.projectId) ?? "") : t("inbox");
  const rows = (tasks: TaskView[]) => (
    <TaskList>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          today={today}
          projectName={project(task)}
          variant="today"
        />
      ))}
    </TaskList>
  );
  if (!d.overdue.length && !todayTasks.length && !d.noDate.length && !doneElsewhere.length) {
    return (
      <div className="pt-5">
        <Empty icon="wb_sunny" title={t("today.empty")} />
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {d.overdue.length > 0 && (
        <section>
          <SectionTitle title={t("group.overdue")} count={d.overdue.length} danger />
          {rows(d.overdue)}
        </section>
      )}
      <section>
        <SectionTitle title={t("group.today")} count={d.today.length} />
        {todayTasks.length || doneElsewhere.length ? (
          rows([...todayTasks, ...doneElsewhere])
        ) : (
          <p className="t-body py-2 text-on-surface-muted">{t("today.empty")}</p>
        )}
      </section>
      {d.noDate.length > 0 && (
        <section>
          <SectionTitle title={t("group.noDate")} count={d.noDate.length} />
          {rows(d.noDate)}
        </section>
      )}
    </div>
  );
}

const APPS = [
  { key: "finance", dot: "dot-finance" },
  { key: "sport", dot: "dot-sport" },
  { key: "study", dot: "dot-study" },
  { key: "archive", dot: "dot-archive" },
] as const;

/** Гроші — завжди в локалі Finance, незалежно від мови інтерфейсу. */
const money = (minor: number, currency: string) =>
  formatMoney(minor, currency, { locale: "uk-UA", trimZeroFraction: true });

/** «З інших додатків»: Finance, Sport і Study — із синхронізації; Archive — ще ні. */
function Signals() {
  const { t, locale } = useI18n();
  const finance = useCommand<FinanceToday | null>("ws.finance.today", {}).data;
  const financeLines = (f: FinanceToday): string[] => {
    const next = f.charges[0];
    const more = f.charges.length - 1;
    const when = (date: string) =>
      date === f.today
        ? t("signals.finance.today")
        : date === addDays(f.today, 1)
          ? t("signals.finance.tomorrow")
          : dayMonth(date, locale);
    const spent = money(f.spentMinor, f.baseCurrency);
    return [
      next
        ? [
            when(next.date),
            next.title,
            money(next.amountMinor, next.currency),
            ...(more > 0 ? [t("signals.finance.more", { n: more })] : []),
          ].join(" · ")
        : t("signals.finance.noCharges"),
      f.limitMinor === null
        ? t("signals.finance.spent", { spent })
        : t(f.over ? "signals.finance.over" : "signals.finance.spentOf", {
            spent,
            limit: money(f.limitMinor, f.baseCurrency),
          }),
    ];
  };
  const sport = useCommand<SportToday | null>("ws.sport.today", {}).data;
  const sportLine = (s: SportToday) =>
    [
      t(`signals.sport.${s.state}`),
      ...(s.label ? [s.label] : []),
      ...(s.start && s.end ? [`${s.start}–${s.end}`] : []),
    ].join(" · ");
  const study = useCommand<StudyToday | null>("ws.study.today", {}).data;
  const studyLines = (s: StudyToday): string[] => [
    [
      s.minutes > 0
        ? t("signals.study.today", { time: formatDuration(s.minutes * 60_000, t) })
        : t("signals.study.notYet"),
      ...(s.streak > 0 ? [t("signals.study.streak", { n: s.streak })] : []),
    ].join(" · "),
    ...(s.next ? [t("signals.study.next", { title: s.next.title })] : []),
  ];
  const archive = useArchiveToday();
  const archiveLines = (a: ArchiveToday): string[] => [
    t("signals.archive.counts", { today: a.today, week: a.week }),
    ...(a.title ? [t("signals.archive.last", { title: a.title })] : []),
  ];
  const lines = (key: (typeof APPS)[number]["key"]): string[] => {
    if (key === "sport") return [sport ? sportLine(sport) : t("signals.sport.none")];
    if (key === "finance") return finance ? financeLines(finance) : [t("signals.finance.none")];
    if (key === "study") return study ? studyLines(study) : [t("signals.study.none")];
    return archive ? archiveLines(archive) : [t("signals.archive.none")];
  };
  return (
    <section>
      <SectionTitle title={t("signals.title")} />
      <ul className="flex flex-col">
        {APPS.map((a) => (
          <li key={a.key} className="flex min-h-13 items-center gap-3.5 py-1">
            <span
              aria-hidden="true"
              className={cn("mx-1.5 size-2.5 shrink-0 rounded-full", a.dot)}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-label truncate">{t(`apps.${a.key}`)}</span>
              {lines(a.key).map((line) => (
                <span key={line} className="t-meta text-on-surface-muted">
                  {line}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
