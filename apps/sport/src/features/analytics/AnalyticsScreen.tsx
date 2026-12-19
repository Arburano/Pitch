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
import {
  cn,
  EmptyState,
  Icon,
  IconButton,
  Input,
  MetaLabel,
  ScreenShell,
  SegmentedControl,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import { type AnalyticsView, go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { BodyMap, cropFor, levelsOf, viewFor } from "../../shared/BodyMap";
import { TrendChart, WeekBars } from "../../shared/charts";
import { useCommand } from "../../shared/data";
import { dayMonth, monthShort, todayLocal, weekdayName } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import {
  ChoiceChips,
  ErrorCard,
  IconTile,
  Tile,
  useSettings,
  useStoredChoice,
  useWeight,
} from "../../shared/ui";
import { Lagging, MuscleBars, MuscleMapCard, MuscleSheet } from "./muscles";
import { PrKindChips, type PrList, RecordsAside, RecordsList, usePrKind } from "./Records";

/** Тижнів у тепловій карті регулярності. */
const HEAT_WEEKS = 20;

type Segment = Exclude<AnalyticsView, "records">;
const SEGMENTS: readonly Segment[] = ["overview", "exercises", "muscles", "body"];

/** Вкладка Аналітика (екрани 16–20, D3). */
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
  const [muscleRange, setMuscleRange] = useStoredChoice<MuscleRange>(
    "sport.analytics.muscleRange",
    MUSCLE_RANGES,
    "week",
  );

  if (view === "records") return <RecordsScreen range={range} onRange={setRange} />;

  const segments = (
    <SegmentedControl
      block={layout !== "expanded"}
      label={t("an.segments")}
      value={view}
      onChange={(v) => go({ tab: "analytics", view: v })}
      options={SEGMENTS.map((s) => ({ value: s, label: t(`an.${s}` as MessageKey) }))}
    />
  );
  const rangeChips =
    view === "muscles" ? (
      <ChoiceChips
        label={t("mu.view")}
        value={muscleRange}
        onChange={setMuscleRange}
        options={MUSCLE_RANGES.map((r) => ({
          value: r,
          label: t(`mu.${r}` as MessageKey),
        }))}
      />
    ) : view === "body" ? null : (
      <ChoiceChips
        label={t("an.range")}
        value={range}
        onChange={setRange}
        options={ANALYTICS_RANGES.map((r) => ({
          value: r,
          label: t(`an.range.${r}${layout === "expanded" ? ".short" : ""}` as MessageKey),
        }))}
      />
    );

  const body =
    view === "exercises" ? (
      <ExerciseAnalytics range={range} exerciseKey={exerciseKey} />
    ) : view === "muscles" ? (
      <MusclesView range={muscleRange} />
    ) : view === "body" ? (
      <EmptyState
        icon="monitor_weight"
        title={t("soon.title")}
        description={t("soon.body")}
        className="mx-auto max-w-lg"
      />
    ) : (
      <Overview range={range} />
    );

  return (
    <ScreenShell
      header={{
        title: t("an.title"),
        large: true,
        actions:
          layout === "expanded" ? (
            <div className="flex items-center gap-3">
              {segments}
              {rangeChips}
            </div>
          ) : undefined,
      }}
      primary={
        <div className="flex flex-col gap-4">
          {layout === "compact" ? (
            <>
              {segments}
              {rangeChips}
            </>
          ) : layout !== "expanded" ? (
            // Горизонтально — один рядок, щоб графіки починались у першому екрані.
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">{segments}</div>
              {rangeChips && <div className="min-w-0 max-w-[55%]">{rangeChips}</div>}
            </div>
          ) : null}
          {body}
        </div>
      }
      tertiary={
        layout === "expanded" && view === "overview" ? <RecordsAside range={range} /> : undefined
      }
      tabs={{ tertiary: { label: t("rec.title"), icon: "trophy" } }}
    />
  );
}

function Card({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3 rounded-xl bg-surface p-5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-title-lg shrink-0">{title}</h2>
        {aside && (
          <span className="t-body-md min-w-0 truncate text-on-surface-variant">{aside}</span>
        )}
      </div>
      {children}
    </section>
  );
}

/** «▲ 22 кг за 12 тижнів» (зростання — акцент, падіння — нейтрально). */
function Change({ text, value }: { text: string; value: number }) {
  return (
    <p
      className={cn(
        "t-body-md tabular-nums",
        value >= 0 ? "text-accent" : "text-on-surface-variant",
      )}
    >
      {value >= 0 ? "▲" : "▼"} {text}
    </p>
  );
}

// ── 16. Огляд ──

function Overview({ range }: { range: AnalyticsRange }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const q = useCommand<AnalyticsOverview>("sport.analytics.overview", { range });
  const consQ = useCommand<AnalyticsConsistency>("sport.analytics.consistency", {
    weeks: HEAT_WEEKS,
  });
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  const data = q.data;
  const empty = data !== undefined && data.totalWorkouts < 2;
  const tiles = <OverviewTiles data={data} empty={empty} />;
  if (empty) {
    return (
      <div className="flex flex-col gap-4">
        {tiles}
        <EmptyState icon="monitoring" title={t("an.empty")} description={t("an.empty.text")} />
      </div>
    );
  }
  const heat = <HeatCard q={consQ} />;
  const strength = <StrengthCard data={data} range={range} />;
  const volume = <VolumeCard data={data} />;
  const hint = (
    <p className="flex items-start gap-2 t-body-md text-on-surface-variant">
      <Icon name="auto_awesome" size={18} />
      {t("an.agentHint")}
    </p>
  );
  if (layout === "compact") {
    return (
      <div className="flex flex-col gap-4">
        {tiles}
        {heat}
        {strength}
        {volume}
        {hint}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 items-start gap-4">
      <div className="flex min-w-0 flex-col gap-4">
        {tiles}
        {heat}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {strength}
        {volume}
        {hint}
      </div>
    </div>
  );
}

function OverviewTiles({ data, empty }: { data: AnalyticsOverview | undefined; empty: boolean }) {
  const { t } = useI18n();
  if (!data) {
    return (
      <div className="grid grid-cols-3 gap-3" aria-busy>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  const dash = "—";
  return (
    <div className="grid grid-cols-3 gap-3">
      <Tile
        label={t("an.streak")}
        value={empty ? dash : data.streak}
        unit={empty ? undefined : t("an.streak.unit")}
      />
      <Tile
        label={t("an.doneRatio")}
        value={empty || data.doneRatio === null ? dash : Math.round(data.doneRatio * 100)}
        unit={empty || data.doneRatio === null ? undefined : "%"}
      />
      <a
        href={href({ tab: "analytics", view: "records" })}
        aria-label={`${t("an.prs")}: ${data.prCount}. ${t("an.prs.open")}`}
        className="rounded-lg transition-state hover:brightness-125"
      >
        <Tile label={t("an.prs")} value={empty ? dash : data.prCount} accent={!empty} />
      </a>
    </div>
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
    "bg-(--c-heat-0)",
    "bg-(--c-heat-1)",
    "bg-(--c-heat-2)",
    "bg-(--c-heat-3)",
    "bg-(--c-heat-4)",
  ];
  const rows = Array.from({ length: 7 }, (_, d) => d);
  return (
    <Card title={t("an.consistency")} aside={t("an.consistency.weeks", { n: HEAT_WEEKS })}>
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
    </Card>
  );
}

function StrengthCard({
  data,
  range,
}: {
  data: AnalyticsOverview | undefined;
  range: AnalyticsRange;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { e1, unitLabel } = useWeight();
  if (!data) return <Skeleton className="h-64 rounded-xl" />;
  const pts = data.strength.points.filter((p) => p.valueG !== null);
  const lifts = data.strength.lifts.map((l) => ex(l, l.key)).join(", ");
  return (
    <Card title={t("an.strength")} aside={t("an.strength.lifts")}>
      {pts.length === 0 || data.strength.currentG === null ? (
        <p className="t-body-md text-on-surface-variant">{t("an.strength.empty")}</p>
      ) : (
        <>
          <p className="t-headline-lg tabular-nums">
            {e1(data.strength.currentG)}
            <span className="t-body-md ml-1 text-on-surface-variant">{unitLabel}</span>
          </p>
          {data.strength.changeG !== null && (
            <Change
              value={data.strength.changeG}
              text={t("an.change", {
                value: `${e1(Math.abs(data.strength.changeG))} ${unitLabel}`,
                range: t(`an.range.${range}.for` as MessageKey),
              })}
            />
          )}
          <TrendChart
            caption={t("an.strength")}
            head={[t("an.week"), t("an.value")]}
            axis={(v) => e1(v)}
            month={(d) => monthShort(d, locale)}
            points={pts.map((p) => ({
              date: p.weekStart,
              value: p.valueG as number,
              tip: `${dayMonth(p.weekStart, locale)} · ${e1(p.valueG)} ${unitLabel}`,
            }))}
          />
          <p className="t-body-md text-on-surface-variant">{lifts}</p>
        </>
      )}
    </Card>
  );
}

function VolumeCard({ data }: { data: AnalyticsOverview | undefined }) {
  const { t, locale } = useI18n();
  const { ton, tonLabel } = useWeight();
  if (!data) return <Skeleton className="h-48 rounded-xl" />;
  const last = data.volume.length - 1;
  return (
    <Card title={t("an.volume")} aside={tonLabel}>
      <WeekBars
        caption={t("an.volume")}
        head={[t("an.week"), t("an.value")]}
        axis={(v) => ton(v)}
        month={(d) => monthShort(d, locale)}
        bars={data.volume.map((v, i) => ({
          date: v.weekStart,
          value: v.volume,
          accent: i === last,
          mark: v.deload ? t("an.deload") : undefined,
          tip: `${ton(v.volume)} ${tonLabel}${v.deload ? ` · ${t("an.deload.aria")}` : ""}`,
        }))}
      />
    </Card>
  );
}

// ── 17. Вправи (аналітика однієї вправи) ──

function ExerciseAnalytics({
  range,
  exerciseKey,
}: {
  range: AnalyticsRange;
  exerciseKey: string | null;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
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
  const musclesQ = useCommand<AnalyticsMuscles>(
    "sport.analytics.muscles",
    layout === "expanded" ? { range: "week" } : null,
  );
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  const data = q.data;
  if (data && data.key === null) {
    return <EmptyState icon="monitoring" title={t("ax.empty")} description={t("an.empty.text")} />;
  }
  const picker = <ExercisePicker data={data} onOpen={() => setPicking(true)} />;
  const chips = (
    <ChoiceChips
      label={t("ax.metric")}
      value={data?.metric ?? metric}
      onChange={setMetric}
      options={EXERCISE_METRICS.map((m) => ({
        value: m,
        label: t(`ax.metric.${m}` as MessageKey),
        disabled: m === "e1rm" && data !== undefined && !data.e1rmAvailable,
      }))}
    />
  );
  const sheet = (
    <PickSheet open={picking} onClose={() => setPicking(false)} current={data?.key ?? null} />
  );
  if (!data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-16" />
        <Skeleton className="h-72 rounded-xl" />
        {sheet}
      </div>
    );
  }
  const none = data.totalWorkouts === 0;
  const chart = none ? (
    <EmptyState icon="fitness_center" title={t("ax.none")} description={t("ax.none.text")} />
  ) : (
    <MetricCard data={data} range={range} />
  );
  const tiles = none ? null : <BestTiles data={data} />;
  const records = none ? null : <RepRecordsTable data={data} />;

  if (layout === "expanded") {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-80 flex-1">{picker}</div>
          {chips}
        </div>
        <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-4">
          <div className="flex min-w-0 flex-col gap-4">
            {chart}
            {tiles}
          </div>
          <MuscleMapCard q={musclesQ} title={t("ax.muscleMap")} width={120} />
          {records}
          <section className="rounded-xl bg-surface p-5">
            <MuscleBars q={musclesQ} />
          </section>
        </div>
        {sheet}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {picker}
      {chips}
      {chart}
      {tiles}
      {records}
      {!data.e1rmAvailable && !none && (
        <p className="t-body-md text-on-surface-variant">{t("ax.noE1rm")}</p>
      )}
      {sheet}
    </div>
  );
}

function ExercisePicker({
  data,
  onOpen,
}: {
  data: AnalyticsExercise | undefined;
  onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const e = data?.exercise;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${t("ax.pick")}: ${e ? ex(e) : ""}`}
      className="flex min-h-16 w-full items-center gap-4 rounded-lg py-2 text-left transition-state hover:bg-surface"
    >
      {e && e.primary.length > 0 ? (
        <BodyMap
          view={viewFor(e.primary)}
          levels={levelsOf(e.primary, e.secondary)}
          width={44}
          crop={cropFor(e.primary)}
          mini
        />
      ) : (
        <IconTile icon="fitness_center" accent />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-lg truncate">{e ? ex(e) : (data?.key ?? "")}</span>
        <span className="t-body-md truncate text-on-surface-variant">
          {data?.firstDate
            ? t("ax.workouts", { n: data.totalWorkouts, date: dayMonth(data.firstDate, locale) })
            : t("ax.noWorkouts")}
        </span>
      </span>
      <Icon name="chevron_right" className="text-on-surface-variant" />
    </button>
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

function MetricCard({ data, range }: { data: AnalyticsExercise; range: AnalyticsRange }) {
  const { t, locale } = useI18n();
  const { w } = useWeight();
  const settings = useSettings();
  const fmt = useMetricFormat()(data.metric);
  const formula = settings.data?.e1rmFormula ?? "epley";
  const hasPr = data.points.some((p) => p.pr);
  return (
    <Card
      title={t(`ax.title.${data.metric}` as MessageKey)}
      aside={data.metric === "e1rm" ? t(`ax.formula.${formula}` as MessageKey) : undefined}
    >
      {data.points.length === 0 ? (
        <p className="t-body-md text-on-surface-variant">{t("rec.empty")}</p>
      ) : (
        <>
          <p className="t-headline-lg tabular-nums">
            {data.current !== null ? fmt.value(data.current) : "—"}
            <span className="t-body-md ml-1 text-on-surface-variant">{fmt.unit}</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-2">
            {data.change !== null && (
              <Change
                value={data.change}
                text={t("an.change", {
                  value: `${fmt.value(Math.abs(data.change))} ${fmt.unit}`,
                  range: t(`an.range.${range}.for` as MessageKey),
                })}
              />
            )}
            {hasPr && (
              <span className="inline-flex items-center gap-1.5 t-body-md text-accent">
                <span aria-hidden className="size-2 rounded-full bg-accent" />
                {t("ax.prs")}
              </span>
            )}
          </div>
          <TrendChart
            height={180}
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
                .join(" · "),
            }))}
          />
        </>
      )}
    </Card>
  );
}

function BestTiles({ data }: { data: AnalyticsExercise }) {
  const { t, locale } = useI18n();
  const { w } = useWeight();
  const today = todayLocal();
  const when = (d: string) => (d === today ? t("train.today").toLowerCase() : dayMonth(d, locale));
  const b = data.bestSet;
  const m = data.maxLoad;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Tile
        label={t("ax.bestSet")}
        value={b ? `${w(b.loadG)} × ${b.reps}` : "—"}
        caption={
          b
            ? [b.rir !== null ? `RIR ${b.rir}` : null, when(b.date)].filter(Boolean).join(" · ")
            : undefined
        }
      />
      <Tile
        label={t("ax.maxLoad")}
        value={m ? `${w(m.loadG)} × ${m.reps}` : "—"}
        caption={m ? when(m.date) : undefined}
      />
    </div>
  );
}

function RepRecordsTable({ data }: { data: AnalyticsExercise }) {
  const { t, locale } = useI18n();
  const { w, unitLabel } = useWeight();
  return (
    <section className="flex flex-col gap-3">
      <MetaLabel>{t("ax.repRecords")}</MetaLabel>
      <table className="w-full rounded-xl bg-surface">
        <caption className="sr-only">{t("ax.repRecords")}</caption>
        <tbody>
          {data.repRecords.map((r) => (
            <tr key={r.reps} className="border-b border-outline-variant last:border-0">
              <th
                scope="row"
                className="t-body-md px-5 py-3 text-left font-normal text-on-surface-variant"
              >
                {t("ax.reps", { n: r.reps })}
              </th>
              <td className="t-title-md px-2 py-3 text-center tabular-nums">
                {r.loadG !== null ? `${w(r.loadG)} ${unitLabel}` : "—"}
              </td>
              <td className="t-body-md px-5 py-3 text-right text-on-surface-variant">
                {r.date ? dayMonth(r.date, locale) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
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
    primary: MuscleGroup[];
    secondary: MuscleGroup[];
  }[] = q.trim()
    ? (search.data?.items ?? []).map((e) => ({
        key: e.key,
        title: ex(e),
        sub: e.name !== ex(e) ? e.name : (e.equipment ?? ""),
        primary: e.primary,
        secondary: e.secondary,
      }))
    : (done.data?.items ?? []).map((e) => ({
        key: e.key,
        title: ex(e, e.key),
        sub: `${t("ax.workouts", { n: e.workouts, date: dayMonth(e.lastDate, locale) })}`,
        primary: e.primary,
        secondary: e.secondary,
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
        {!q.trim() && <MetaLabel>{t("ax.frequent")}</MetaLabel>}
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
                <BodyMap
                  view={viewFor(e.primary)}
                  levels={levelsOf(e.primary, e.secondary)}
                  width={40}
                  crop={cropFor(e.primary)}
                  mini
                />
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

// ── 18. Мʼязи ──

function MusclesView({ range }: { range: MuscleRange }) {
  const layout = useLayoutClass();
  const q = useCommand<AnalyticsMuscles>("sport.analytics.muscles", { range });
  const [selected, setSelected] = useState<MuscleGroup | null>(null);
  const map = (
    <MuscleMapCard
      q={q}
      selected={selected}
      onSelect={setSelected}
      width={layout === "compact-landscape" ? 110 : 140}
    />
  );
  const bars = <MuscleBars q={q} onSelect={setSelected} selected={selected} />;
  const lagging = <Lagging q={q} onSelect={setSelected} />;
  const sheet = <MuscleSheet data={q.data} muscle={selected} onClose={() => setSelected(null)} />;
  if (layout === "compact") {
    return (
      <div className="flex flex-col gap-6">
        {map}
        {bars}
        {lagging}
        {sheet}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-6">
      {map}
      <div className="flex min-w-0 flex-col gap-6">
        {bars}
        {lagging}
      </div>
      {sheet}
    </div>
  );
}

// ── 20. Рекорди ──

function RecordsScreen({
  range,
  onRange,
}: {
  range: AnalyticsRange;
  onRange: (r: AnalyticsRange) => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = usePrKind();
  const q = useCommand<PrList>("sport.analytics.prs", { range, kind });
  return (
    <ScreenShell
      header={{
        title: t("rec.title"),
        meta: q.data
          ? t("rec.count", { n: q.data.total, range: t(`an.range.${range}.for` as MessageKey) })
          : undefined,
        back: (
          <IconButton
            icon="arrow_back"
            label={t("common.back")}
            onClick={() => go({ tab: "analytics", view: "overview" })}
          />
        ),
      }}
      primary={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          <PrKindChips value={kind} onChange={setKind} />
          <ChoiceChips
            label={t("an.range")}
            value={range}
            onChange={onRange}
            options={ANALYTICS_RANGES.map((r) => ({
              value: r,
              label: t(`an.range.${r}` as MessageKey),
            }))}
          />
          <RecordsList q={q} />
        </div>
      }
    />
  );
}
