import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import {
  addDays,
  type EstimateSuggestion,
  type FinanceToday,
  type ProjectWithStats,
  type ReviewSummary,
  type SportToday,
  type StudyToday,
  type TaskView,
  type TodayResult,
  type WeekDay,
} from "@study/workspace-module";
import { type ReactNode, useMemo, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { type ArchiveToday, useArchiveToday } from "../../shared/archiveToday";
import { type Query, useCommand, useWorkspace } from "../../shared/data";
import { dayMonth, longDate, money, todayLocal, weekdayShort } from "../../shared/format";
import { Say, useSay } from "../../shared/Say";
import { todaySay } from "../../shared/sayText";
import { formatDuration, formatMinutes } from "../../shared/timer";
import {
  ActionButton,
  Empty,
  ErrorCard,
  HeaderAdd,
  SectionTitle,
  Segments,
  TaskList,
  TaskRow,
  useTaskActions,
} from "../../shared/ui";
import { GoalsCard } from "./GoalsCard";
import { RoutineCard } from "./RoutineCard";
import { TodayTitle } from "./TodayTitle";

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
    heading: <TodayTitle value="list" />,
    plain: true,
    large: true,
    meta: (
      <span className="t-body tracking-normal text-on-surface-muted normal-case">
        {longDate(today, locale)}
      </span>
    ),
    actions: (
      <>
        <IconButton
          icon="settings"
          label={t("brief.settings")}
          onClick={agent.openSettings}
          className="rounded-full"
        />
        {expanded ? (
          <ActionButton tone="accent" icon="add" onClick={() => actions.quick()}>
            {t("today.newTask")}
          </ActionButton>
        ) : (
          <HeaderAdd label={t("today.newTask")} onClick={() => actions.quick()} />
        )}
      </>
    ),
  };

  const say = <TodaySay data={data.data} today={today} />;
  const strip = <WeekStrip days={data.data?.week} today={today} />;
  const weekCard = <WeekProgress week={week} focusMinutes={day.data?.focusMinutes} />;
  const signals = <Signals />;
  const groups = <Groups data={data} today={today} names={names} />;

  let body: ReactNode;
  if (expanded) {
    body = (
      <div className="flex flex-col gap-1">
        {say}
        {strip}
        <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-12">
          <div>{groups}</div>
          <div className="flex flex-col">
            <RoutineCard />
            <GoalsCard />
            {weekCard}
            {signals}
          </div>
        </div>
      </div>
    );
  } else if (layout === "compact-landscape" || layout === "medium") {
    body = (
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start gap-7">
        <div className="flex flex-col gap-3">
          {say}
          {strip}
          <RoutineCard />
          <GoalsCard />
          {weekCard}
          {signals}
        </div>
        <div className="-mt-5">{groups}</div>
      </div>
    );
  } else {
    // Телефон: спершу задачі, потім підсумок тижня й інші додатки.
    body = (
      <div className="flex flex-col pb-4">
        {strip}
        <RoutineCard />
        {groups}
        <GoalsCard />
        {weekCard}
        {signals}
        {say}
      </div>
    );
  }
  return <ScreenShell header={header} primary={body} />;
}

/** Слова Іскри про день: скільки задач, з чого почати, «Спланувати день». */
function TodaySay({ data, today }: { data: TodayResult | undefined; today: string }) {
  const { t, locale } = useI18n();
  const agent = useAgentUi();
  const { readOnly } = useWorkspace();
  const [planning, setPlanning] = useState(false);
  const estimates = useCommand<EstimateSuggestion[]>("ws.task.estimates", {});
  // «За проєктом» — надто грубо, щоб казати «схоже займало».
  const guesses = useMemo(
    () =>
      new Map(
        estimates.data?.filter((x) => x.basis !== "project").map((x) => [x.taskId, x.minutes]),
      ),
    [estimates.data],
  );
  const text = data && estimates.status !== "loading" ? todaySay(data, locale, t, guesses) : null;
  const state = useSay("today", text ? today : null);
  const plan = async () => {
    setPlanning(true);
    try {
      await agent.planDay();
    } finally {
      setPlanning(false);
    }
  };
  return (
    <Say
      state={state}
      text={text ?? ""}
      action={{
        label: planning ? t("brief.planning") : t("brief.plan"),
        busy: planning,
        disabled: readOnly,
        run: () => void plan(),
      }}
      later={t("say.later")}
    />
  );
}

function WeekStrip({ days, today }: { days: WeekDay[] | undefined; today: string }) {
  const { t, locale } = useI18n();
  if (!days) return <Skeleton className="h-20 rounded-2xl" />;
  return (
    <ol aria-label={t("week.strip")} className="-mx-1.5 grid grid-cols-7 pt-1 pb-1">
      {days.map((d) => {
        const isToday = d.date === today;
        const load = Math.min(3, d.total);
        return (
          <li
            key={d.date}
            aria-label={t("week.dayLoad", { day: weekdayShort(d.date, locale), n: d.total })}
            aria-current={isToday ? "date" : undefined}
            className={cn(
              "t-meta flex flex-col items-center gap-1 font-normal",
              isToday ? "text-on-surface" : "text-on-surface-muted",
            )}
          >
            <span>{weekdayShort(d.date, locale)}</span>
            <span
              className={cn(
                "t-task flex size-9.5 items-center justify-center rounded-full tabular-nums",
                isToday ? "bg-accent font-semibold text-on-accent" : "text-on-surface-variant",
              )}
            >
              {Number(d.date.slice(8))}
            </span>
            <span aria-hidden="true" className="flex h-1 gap-0.75">
              {[0, 1, 2].map((i) => (
                <i
                  key={i}
                  className={cn(
                    "size-1 rounded-full",
                    i < load ? "bg-(--c-accent-text)" : "bg-surface-bright",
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

/** Тиждень поділками: одна поділка — одна задача; назва веде в «Огляд». */
function WeekProgress({
  week,
  focusMinutes,
}: {
  week: Query<ReviewSummary>;
  focusMinutes: number | undefined;
}) {
  const { t } = useI18n();
  if (week.status === "error") {
    return <ErrorCard title={t("review.error")} message={week.message} onRetry={week.retry} />;
  }
  if (!week.data) return <Skeleton className="mt-5 h-16 rounded-2xl" />;
  const w = week.data;
  return (
    <section>
      <SectionTitle
        title={t("review.week")}
        action={
          <a
            href={href({ tab: "review" })}
            aria-label={t("week.link")}
            className="t-body inline-flex items-center gap-0.5 text-on-surface-muted tabular-nums transition-state hover:text-on-surface touch:-my-3 touch:min-h-11"
          >
            {w.planned > 0 ? t("count.of", { done: w.plannedDone, total: w.planned }) : null}
            <Icon name="chevron_right" size={18} />
          </a>
        }
      />
      {w.planned === 0 ? (
        <p className="t-body text-on-surface-muted">{t("week.empty")}</p>
      ) : (
        <Segments done={w.plannedDone} total={w.planned} label={t("week.done")} className="my-3" />
      )}
      {focusMinutes !== undefined && (
        <p className="t-body text-on-surface-muted">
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

const APPS = ["finance", "sport", "study", "archive"] as const;

/** «З інших додатків»: Finance, Sport і Study — із синхронізації; Archive — з цього пристрою. */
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
  const lines = (key: (typeof APPS)[number]): string[] => {
    if (key === "sport") return [sport ? sportLine(sport) : t("signals.sport.none")];
    if (key === "finance") return finance ? financeLines(finance) : [t("signals.finance.none")];
    if (key === "study") return study ? studyLines(study) : [t("signals.study.none")];
    return archive ? archiveLines(archive) : [t("signals.archive.none")];
  };
  return (
    <section>
      <SectionTitle title={t("signals.title")} />
      <ul className="flex flex-col">
        {APPS.map((key) => (
          <li key={key} className="flex items-baseline justify-between gap-6 py-2">
            <span className="t-task shrink-0">{t(`apps.${key}`)}</span>
            <span className="flex min-w-0 flex-col text-right">
              {lines(key).map((line) => (
                <span key={line} className="t-label font-normal text-on-surface-muted">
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
