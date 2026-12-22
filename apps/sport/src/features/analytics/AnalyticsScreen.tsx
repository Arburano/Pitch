import {
  ANALYTICS_RANGES,
  type AnalyticsConsistency,
  type AnalyticsExercise,
  type AnalyticsExerciseRow,
  type AnalyticsMuscles,
  type AnalyticsOverview,
  type AnalyticsRange,
  addDays,
  EXERCISE_METRICS,
  type ExerciseMetric,
  type ExerciseView,
  MUSCLE_RANGES,
  type MuscleGroup,
  type MuscleRange,
  weekStartOf,
} from "@study/sport-module";
import { cn, EmptyState, Input, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useMemo, useState } from "react";
import { type AnalyticsView, go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { TrendChart, WeekBars } from "../../shared/charts";
import { type ExerciseLike, exerciseShot, levelsOf } from "../../shared/clip";
import { useCommand } from "../../shared/data";
import { ExerciseThumb, FigurePair, useStage } from "../../shared/Figure";
import { dayMonth, monthShort, todayLocal, weekdayName } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { Line, RoundButton, Segments, StudioScreen } from "../../shared/studio";
import {
  ChoiceChips,
  ErrorCard,
  Section,
  useSettings,
  useStoredChoice,
  useWeight,
} from "../../shared/ui";
import { HeatLegend, Lagging, MuscleBars, MuscleFigure, MuscleSheet } from "./muscles";
import { PrKindChips, type PrList, RecordsList, usePrKind } from "./Records";

/** Тижнів у тепловій карті регулярності. */
const HEAT_WEEKS = 20;
type ProgressView = Exclude<AnalyticsView, "exercises">;
const SECTIONS: readonly ProgressView[] = ["overview", "muscles", "records"];

/** Вкладка «Прогрес»: сила, м'язи за тиждень, рекорди; окремо — графік однієї вправи. */
export function AnalyticsScreen({
  view,
  exerciseKey,
}: {
  view: AnalyticsView;
  exerciseKey: string | null;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [range, setRange] = useStoredChoice<AnalyticsRange>(
    "sport.analytics.range",
    ANALYTICS_RANGES,
    "12w",
  );
  const ranges = (
    <ChoiceChips
      label={t("an.range")}
      value={range}
      onChange={setRange}
      options={ANALYTICS_RANGES.map((r) => ({
        value: r,
        label: t(`an.range.${r}` as MessageKey),
      }))}
    />
  );
  if (view === "exercises") {
    return <ExerciseAnalytics range={range} ranges={ranges} exerciseKey={exerciseKey} />;
  }
  const tabs = (
    <Segments
      label={t("an.segments")}
      value={view}
      onChange={(v) => go({ tab: "analytics", view: v })}
      options={SECTIONS.map((s) => ({ value: s, label: t(`an.${s}` as MessageKey) }))}
      className={layout === "expanded" ? "min-w-84" : undefined}
    />
  );
  if (view === "muscles") return <MusclesView tabs={tabs} />;
  if (view === "records") return <RecordsView tabs={tabs} range={range} ranges={ranges} />;
  return <Strength tabs={tabs} range={range} ranges={ranges} />;
}

// ── Сила ──

function Strength({
  tabs,
  range,
  ranges,
}: {
  tabs: ReactNode;
  range: AnalyticsRange;
  ranges: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { e1, unitLabel } = useWeight();
  const q = useCommand<AnalyticsOverview>("sport.analytics.overview", { range });
  const consQ = useCommand<AnalyticsConsistency>("sport.analytics.consistency", {
    weeks: HEAT_WEEKS,
  });
  const liftsQ = useCommand<{ items: AnalyticsExerciseRow[] }>("sport.analytics.exercises", {
    range,
    limit: 8,
  });
  const data = q.data;
  const forRange = t(`an.range.${range}.for` as MessageKey);

  if (q.status === "error") {
    return (
      <StudioScreen
        title={t("nav.analytics")}
        tabs={tabs}
        sheet={<ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />}
      />
    );
  }
  if (!data) {
    return (
      <StudioScreen
        title={t("nav.analytics")}
        tabs={tabs}
        busy
        dark={<Skeleton className="h-52" />}
        sheet={<Skeleton className="h-80" />}
      />
    );
  }
  if (data.totalWorkouts < 2) {
    return (
      <StudioScreen
        title={t("nav.analytics")}
        tabs={tabs}
        sheet={
          <EmptyState icon="monitoring" title={t("an.empty")} description={t("an.empty.text")} />
        }
      />
    );
  }
  const pts = data.strength.points.filter((p) => p.valueG !== null);
  const sum = data.strength.currentG;
  const change = data.strength.changeG;
  let top = Number.NEGATIVE_INFINITY;
  const marks = pts.map((p, i) => {
    const v = p.valueG as number;
    const pr = i > 0 && v > top;
    top = Math.max(top, v);
    return pr;
  });
  const stats = [
    { value: String(data.streak), label: t("an.streak", { n: data.streak }) },
    ...(data.doneRatio !== null
      ? [{ value: `${Math.round(data.doneRatio * 100)} %`, label: t("an.doneRatio") }]
      : []),
    { value: String(data.workouts), label: t("an.workouts", { n: data.workouts }) },
  ];
  return (
    <StudioScreen
      title={sum !== null ? t("an.sum", { value: `${e1(sum)} ${unitLabel}` }) : t("nav.analytics")}
      sub={
        sum !== null
          ? [
              t("an.sum.lifts", { list: data.strength.lifts.map((l) => ex(l, l.key)).join(", ") }),
              change
                ? t(change > 0 ? "an.sum.up" : "an.sum.down", {
                    range: forRange,
                    value: `${e1(Math.abs(change))} ${unitLabel}`,
                  })
                : "",
              marks.some(Boolean) ? t("an.sum.dots") : "",
            ]
              .filter(Boolean)
              .join(" ")
          : t("an.strength.empty")
      }
      tabs={tabs}
      dark={
        <div className="flex flex-col gap-6">
          {pts.length > 0 && (
            <TrendChart
              height={220}
              caption={t("an.strength")}
              head={[t("an.week"), t("an.value")]}
              axis={(v) => e1(v)}
              month={(d) => monthShort(d, locale)}
              points={pts.map((p, i) => ({
                date: p.weekStart,
                value: p.valueG as number,
                pr: marks[i],
                tip: `${dayMonth(p.weekStart, locale)}, ${e1(p.valueG)} ${unitLabel}`,
              }))}
            />
          )}
          {ranges}
          <HeatCard q={consQ} />
        </div>
      }
      sheet={
        <div className="flex flex-col gap-8">
          <ul className="flex flex-col">
            {(liftsQ.data?.items ?? []).map((l) => (
              <Line
                key={l.key}
                href={href({ tab: "analytics", view: "exercises", key: l.key })}
                lead={
                  <ExerciseThumb exercise={{ ...l, name: l.name ?? l.key }} className="size-14" />
                }
                title={ex(l, l.key)}
                sub={
                  l.changeG
                    ? `${l.changeG > 0 ? "+" : "−"}${e1(Math.abs(l.changeG))} ${unitLabel} ${forRange}`
                    : t("an.same", { range: forRange })
                }
                value={l.e1rmG !== null ? `${e1(l.e1rmG)} ${unitLabel}` : undefined}
              />
            ))}
          </ul>
          <dl className="flex justify-between gap-4">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse">
                <dt className="t-body-md text-on-surface-variant">{s.label}</dt>
                <dd className="t-headline-lg tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
          <VolumeBars data={data} />
          <p className="t-body-md text-on-surface-variant">{t("an.e1rm")}</p>
        </div>
      }
    />
  );
}

/** Теплова карта: 20 тижнів × 7 днів, крок тепла — за обсягом дня; тап → тренування. */
function HeatCard({ q }: { q: ReturnType<typeof useCommand<AnalyticsConsistency>> }) {
  const { t, locale } = useI18n();
  const { ton, tonLabel } = useWeight();
  const settings = useSettings();
  const ws = settings.data?.weekStart ?? 1;
  const today = todayLocal();
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) return <Skeleton className="h-56 rounded-xl" />;
  const days = new Map(q.data.days.map((d) => [d.date, d]));
  const start = addDays(weekStartOf(today, ws), -7 * (HEAT_WEEKS - 1));
  const HEAT = [
    "bg-on-surface/12",
    "bg-(--c-heat-1)",
    "bg-(--c-heat-2)",
    "bg-(--c-heat-3)",
    "bg-(--c-heat-4)",
  ];
  const rows = Array.from({ length: 7 }, (_, d) => d);
  return (
    <Section
      title={t("an.consistency")}
      aside={
        <span className="t-body-md text-on-surface-variant">
          {t("an.consistency.weeks", { n: HEAT_WEEKS })}
        </span>
      }
    >
      {/* biome-ignore lint/a11y/useSemanticElements: сітка днів-посилань, не поле форми */}
      <div
        className="grid grid-flow-col grid-cols-[auto_repeat(20,minmax(0,1fr))] grid-rows-7 gap-1"
        role="group"
        aria-label={t("an.consistency.aria", { n: q.data.days.length, weeks: HEAT_WEEKS })}
      >
        {rows.map((d) => {
          const iso = ws === 1 ? d + 1 : d === 0 ? 7 : d;
          return (
            <span
              key={`d${d}`}
              aria-hidden
              className="flex items-center pr-1 t-label-sm leading-none text-on-surface-muted normal-case"
            >
              {d % 2 === 0 ? weekdayName(iso, locale) : ""}
            </span>
          );
        })}
        {Array.from({ length: HEAT_WEEKS * 7 }, (_, i) => {
          const date = addDays(start, i);
          const day = days.get(date);
          const cls = cn(
            "aspect-square min-w-0 rounded-[3px]",
            date > today ? "bg-transparent" : HEAT[day?.level ?? 0],
          );
          if (!day) return <span key={date} className={cls} />;
          const label = t("an.consistency.cell", {
            date: dayMonth(date, locale),
            volume: `${ton(day.volume)} ${tonLabel}`,
          });
          return (
            <a
              key={date}
              href={href({ tab: "workout", id: day.workoutIds[0] as string })}
              title={label}
              className={cn(cls, "outline-offset-1 hover:outline hover:outline-on-surface")}
            >
              <span className="sr-only">{label}</span>
            </a>
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-1.5 t-body-md text-on-surface-variant">
        {t("an.less")}
        {HEAT.map((c) => (
          <span key={c} className={cn("size-3 rounded-[3px]", c)} />
        ))}
        {t("an.more")}
      </div>
    </Section>
  );
}

/** Обсяг по тижнях. */
function VolumeBars({ data }: { data: AnalyticsOverview }) {
  const { t, locale } = useI18n();
  const { ton, tonLabel } = useWeight();
  const last = data.volume.length - 1;
  return (
    <Section title={t("an.volume", { unit: tonLabel })}>
      <WeekBars
        caption={t("an.volume", { unit: tonLabel })}
        head={[t("an.week"), t("an.value")]}
        axis={(v) => ton(v)}
        month={(d) => monthShort(d, locale)}
        bars={data.volume.map((v, i) => ({
          date: v.weekStart,
          value: v.volume,
          accent: i === last,
          mark: v.deload ? t("an.deload") : undefined,
          tip: `${ton(v.volume)} ${tonLabel}${v.deload ? `, ${t("an.deload.aria")}` : ""}`,
        }))}
      />
    </Section>
  );
}

// ── Вправа ──

function ExerciseAnalytics({
  range,
  ranges,
  exerciseKey,
}: {
  range: AnalyticsRange;
  ranges: ReactNode;
  exerciseKey: string | null;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { w } = useWeight();
  const settings = useSettings();
  const [metric, setMetric] = useStoredChoice<ExerciseMetric>(
    "sport.analytics.metric",
    EXERCISE_METRICS,
    "e1rm",
  );
  const [picking, setPicking] = useState(false);
  const q = useCommand<AnalyticsExercise>("sport.analytics.exercise", {
    range,
    ...(exerciseKey ? { key: exerciseKey } : {}),
    // e1RM — типово: модуль сам перейде на «Найкращий підхід», якщо e1RM недоступний.
    ...(metric !== "e1rm" ? { metric } : {}),
  });
  const data = q.data;
  const e = data?.exercise ?? null;
  const fmt = useMetricFormat()(data?.metric ?? metric);
  const back = (
    <RoundButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() => go({ tab: "analytics", view: "overview" })}
    />
  );
  const swap = <RoundButton icon="search" label={t("ax.pick")} onClick={() => setPicking(true)} />;
  const none = data !== undefined && data.totalWorkouts === 0;
  const today = todayLocal();
  const when = (d: string) => (d === today ? t("train.today").toLowerCase() : dayMonth(d, locale));
  let sheet: ReactNode;
  if (q.status === "error") {
    sheet = <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  } else if (!data) {
    sheet = <Skeleton className="h-96" />;
  } else if (data.key === null) {
    sheet = <EmptyState icon="monitoring" title={t("ax.empty")} description={t("an.empty.text")} />;
  } else if (none) {
    sheet = (
      <EmptyState icon="fitness_center" title={t("ax.none")} description={t("ax.none.text")} />
    );
  } else {
    const b = data.bestSet;
    const m = data.maxLoad;
    const formula = settings.data?.e1rmFormula ?? "epley";
    sheet = (
      <div className="flex flex-col gap-6">
        <ChoiceChips
          label={t("ax.metric")}
          value={data.metric}
          onChange={setMetric}
          options={EXERCISE_METRICS.map((x) => ({
            value: x,
            label: t(`ax.metric.${x}` as MessageKey),
            disabled: x === "e1rm" && !data.e1rmAvailable,
          }))}
        />
        <div>
          <p className="t-sp-big tabular-nums">
            {data.current !== null ? fmt.value(data.current) : "0"}
            <span className="t-headline-md ml-1.5">{fmt.unit}</span>
          </p>
          <p className="t-body-md mt-2 text-on-surface-variant">
            {t(`ax.title.${data.metric}` as MessageKey)}
            {data.metric === "e1rm" ? ` (${t(`ax.formula.${formula}` as MessageKey)})` : ""}
            {data.change
              ? `, ${data.change > 0 ? "+" : "−"}${fmt.value(Math.abs(data.change))} ${t(
                  `an.range.${range}.for` as MessageKey,
                )}`
              : ""}
            {data.points.some((p) => p.pr) ? `. ${t("an.sum.dots")}` : ""}
          </p>
        </div>
        {data.points.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("ax.noPoints")}</p>
        ) : (
          <TrendChart
            height={190}
            caption={t(`ax.title.${data.metric}` as MessageKey)}
            head={[t("an.date"), t("an.value")]}
            axis={(v) => fmt.value(v)}
            month={(d) => monthShort(d, locale)}
            points={data.points.map((p) => ({
              date: p.date,
              value: p.value,
              pr: p.pr,
              tip: [
                dayMonth(p.date, locale),
                `${fmt.value(p.value)} ${fmt.unit}`,
                p.set ? `${w(p.set.loadG)} × ${p.set.reps ?? "–"}` : null,
                p.pr ? t("train.pr") : null,
              ]
                .filter(Boolean)
                .join(", "),
            }))}
          />
        )}
        {ranges}
        <ul className="flex flex-col">
          {b && (
            <Line
              title={t("ax.bestSet")}
              sub={[when(b.date), b.rir !== null ? t("ax.rir", { n: b.rir }) : null]
                .filter(Boolean)
                .join(", ")}
              value={`${w(b.loadG)} × ${b.reps}`}
            />
          )}
          {m && (
            <Line title={t("ax.maxLoad")} sub={when(m.date)} value={`${w(m.loadG)} × ${m.reps}`} />
          )}
        </ul>
        <RepRecords data={data} />
        {!data.e1rmAvailable && (
          <p className="t-body-md text-on-surface-variant">{t("ax.noE1rm")}</p>
        )}
      </div>
    );
  }
  const name = e ? ex(e) : (data?.key ?? t("nav.analytics"));
  const stage = useStage(e ? exerciseShot(e) : null, name);
  return (
    <>
      <StudioScreen
        title={name}
        sub={
          data?.firstDate
            ? t("ax.workouts", { n: data.totalWorkouts, date: dayMonth(data.firstDate, locale) })
            : undefined
        }
        back={back}
        actions={swap}
        busy={!data}
        stage={
          e && (
            <>
              {stage.view}
              <div className="absolute right-5 bottom-5 z-10 flex gap-2">
                {stage.play}
                {stage.reset}
              </div>
            </>
          )
        }
        stageClass="h-[36dvh] min-h-60"
        sheet={sheet}
      />
      <PickSheet open={picking} onClose={() => setPicking(false)} current={data?.key ?? null} />
    </>
  );
}

/** Значення метрики з одиницею. */
function useMetricFormat() {
  const { t } = useI18n();
  const { w, e1, unitLabel, ton, tonLabel } = useWeight();
  return (metric: ExerciseMetric) => ({
    value: (v: number) =>
      metric === "volume"
        ? ton(v)
        : metric === "reps"
          ? String(v)
          : metric === "e1rm"
            ? e1(v)
            : w(v),
    unit: metric === "volume" ? tonLabel : metric === "reps" ? t("set.reps") : unitLabel,
  });
}

function RepRecords({ data }: { data: AnalyticsExercise }) {
  const { t, locale } = useI18n();
  const { w, unitLabel } = useWeight();
  const rows = data.repRecords.filter((r) => r.loadG !== null);
  if (rows.length === 0) return null;
  return (
    <Section title={t("ax.repRecords")}>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <Line
            key={r.reps}
            title={t("ax.reps", { n: r.reps })}
            sub={r.date ? dayMonth(r.date, locale) : undefined}
            value={`${w(r.loadG)} ${unitLabel}`}
          />
        ))}
      </ul>
    </Section>
  );
}

/** Вибір вправи: найчастіші в історії або пошук по бібліотеці. */
function PickSheet({
  open,
  onClose,
  current,
}: {
  open: boolean;
  onClose: () => void;
  current: string | null;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const [q, setQ] = useState("");
  const done = useCommand<{ items: AnalyticsExerciseRow[] }>(
    "sport.analytics.exercises",
    open ? { range: "all", limit: 60 } : null,
  );
  const search = useCommand<{ items: ExerciseView[] }>(
    "sport.exercise.search",
    open && q.trim() ? { q, limit: 30 } : null,
  );
  const pick = (key: string) => {
    onClose();
    setQ("");
    go({ tab: "analytics", view: "exercises", key });
  };
  const list: {
    key: string;
    title: string;
    sub: string;
    like: ExerciseLike;
  }[] = q.trim()
    ? (search.data?.items ?? []).map((e) => ({
        key: e.key,
        like: { ...e, name: e.name ?? e.key },
        title: ex(e),
        sub: e.name !== ex(e) ? e.name : (e.equipment ?? ""),
      }))
    : (done.data?.items ?? []).map((e) => ({
        key: e.key,
        like: { ...e, name: e.name ?? e.key },
        title: ex(e, e.key),
        sub: `${t("ax.workouts", { n: e.workouts, date: dayMonth(e.lastDate, locale) })}`,
      }));
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("ax.pickTitle")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-3">
        <Input
          icon="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("lib.search")}
          aria-label={t("lib.search")}
        />
        {!q.trim() && <h3 className="t-title-md">{t("ax.frequent")}</h3>}
        {(q.trim() ? search : done).status === "loading" && <Skeleton className="h-40" />}
        {list.length === 0 && (q.trim() ? search : done).status === "ready" && (
          <p className="t-body-md text-on-surface-variant">{t("lib.empty")}</p>
        )}
        <ul className="flex flex-col gap-1">
          {list.map((e) => (
            <li key={e.key}>
              <button
                type="button"
                aria-current={e.key === current}
                onClick={() => pick(e.key)}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-md px-2 text-left transition-state hover:bg-surface-high",
                  e.key === current && "bg-surface-high",
                )}
              >
                <ExerciseThumb exercise={e.like} className="size-14" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-title-md truncate">{e.title}</span>
                  <span className="t-body-md truncate text-on-surface-variant">{e.sub}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}

// ── М'язи ──

function MusclesView({ tabs }: { tabs: ReactNode }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [range, setRange] = useStoredChoice<MuscleRange>(
    "sport.analytics.muscleRange",
    MUSCLE_RANGES,
    "week",
  );
  const q = useCommand<AnalyticsMuscles>("sport.analytics.muscles", { range });
  const [selected, setSelected] = useState<MuscleGroup | null>(null);
  const bars = <MuscleBars q={q} onSelect={setSelected} selected={selected} />;
  const lagging = range === "recovery" ? null : <Lagging q={q} />;
  return (
    <>
      <StudioScreen
        title={t(`mu.title.${range}` as MessageKey)}
        tabs={tabs}
        busy={!q.data}
        stage={<MuscleFigure q={q} onSelect={setSelected} />}
        stageClass="h-[48dvh]"
        sheet={
          q.status === "error" ? (
            <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
          ) : (
            <div className="flex flex-col gap-6">
              <ChoiceChips
                label={t("mu.view")}
                value={range}
                onChange={setRange}
                options={MUSCLE_RANGES.map((r) => ({
                  value: r,
                  label: t(`mu.${r}` as MessageKey),
                }))}
              />
              {layout !== "expanded" && lagging}
              <HeatLegend from={t("mu.legend.none")} to={t("mu.legend.target")} />
              {bars}
              {layout === "expanded" && lagging}
            </div>
          )
        }
      />
      <MuscleSheet data={q.data} muscle={selected} onClose={() => setSelected(null)} />
    </>
  );
}

// ── Рекорди ──

function RecordsView({
  tabs,
  range,
  ranges,
}: {
  tabs: ReactNode;
  range: AnalyticsRange;
  ranges: ReactNode;
}) {
  const { t } = useI18n();
  const [kind, setKind] = usePrKind();
  const q = useCommand<PrList>("sport.analytics.prs", { range, kind });
  // Підсвічуємо м'язи вправ із рекордами.
  const exQ = useCommand<{ items: AnalyticsExerciseRow[] }>("sport.analytics.exercises", {
    range: "all",
  });
  const levels = useMemo(() => {
    const keys = new Set((q.data?.items ?? []).map((p) => p.exerciseKey));
    const rows = (exQ.data?.items ?? []).filter((e) => keys.has(e.key));
    return levelsOf(
      rows.flatMap((e) => e.primary),
      rows.flatMap((e) => e.secondary),
    );
  }, [q.data, exQ.data]);
  const n = q.data?.total ?? 0;
  return (
    <StudioScreen
      title={q.data ? t("rec.count", { n }) : t("rec.title")}
      sub={t("rec.sub", { range: t(`an.range.${range}.for` as MessageKey) })}
      tabs={tabs}
      busy={!q.data}
      stage={<FigurePair levels={levels} label={t("rec.figure")} />}
      stageClass="h-[38dvh]"
      sheet={
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            {ranges}
            <PrKindChips value={kind} onChange={setKind} />
          </div>
          <RecordsList q={q} />
        </div>
      }
    />
  );
}
