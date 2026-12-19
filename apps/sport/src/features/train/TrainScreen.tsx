import {
  addDays,
  type PlanDetail,
  type TodayResult,
  type WorkoutView,
  weekStartOf,
} from "@study/sport-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  Keycap,
  ScreenShell,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import {
  elapsed,
  longDate,
  minutes,
  shortDate,
  todayLocal,
  weekdayShort,
} from "../../shared/format";
import { useExercises, useNames, useNow, useWorkoutDetails } from "../../shared/hooks";
import { dayMuscles, estimateMinutes, groupItems } from "../../shared/plan";
import { majorPrs } from "../../shared/prs";
import { ErrorCard, IconTile, Section, Tile, useWeight } from "../../shared/ui";

export interface WorkoutListItem extends WorkoutView {
  setCount: number;
  exerciseCount: number;
  volume: number;
  durationMs: number | null;
}
export interface WorkoutList {
  total: number;
  items: WorkoutListItem[];
}

/** Тижнів у теплокарті регулярності. */
const HEAT_WEEKS = 20;

export function TrainScreen({ settingsAction }: { settingsAction: ReactNode }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const today = todayLocal();
  const from = addDays(weekStartOf(today, 1), -7 * (HEAT_WEEKS - 1));
  const todayQ = useCommand<TodayResult>("sport.workout.today", {});
  const listQ = useCommand<WorkoutList>("sport.workout.list", { from, limit: 400 });
  const [switching, setSwitching] = useState(false);

  const hero = <Hero q={todayQ} onSwitch={() => setSwitching(true)} />;
  const week = <WeekStrip q={todayQ} />;
  const last = <LastWorkout q={todayQ} />;
  const tiles = (
    <WeekTiles q={listQ} today={today} plannedDays={todayQ.data?.plan?.daysPerWeek ?? null} />
  );
  const heat = <Consistency q={listQ} today={today} />;
  const history = <History q={listQ} />;

  let body: ReactNode;
  if (layout === "expanded") {
    body = (
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start gap-6">
          <div className="overflow-hidden rounded-xl">{hero}</div>
          <div className="flex flex-col gap-6">
            <div className="rounded-xl bg-surface p-5">{week}</div>
            <div className="rounded-xl bg-surface p-5">{heat}</div>
          </div>
        </div>
        {tiles}
      </div>
    );
  } else if (layout === "compact") {
    body = (
      <div className="flex flex-col gap-6">
        <div className="-mx-4 -mt-4">{hero}</div>
        {week}
        {last}
        {tiles}
        {history}
        {heat}
      </div>
    );
  } else {
    body = (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="overflow-hidden rounded-xl">{hero}</div>
        <div className="flex flex-col gap-6">
          {week}
          {last}
          {tiles}
          {history}
        </div>
      </div>
    );
  }

  return (
    <>
      <ScreenShell
        header={{
          title: t("train.title"),
          meta: longDate(today, locale),
          large: true,
          actions: settingsAction,
        }}
        primary={body}
        tertiary={layout === "expanded" ? history : undefined}
        tabs={{ tertiary: { label: t("train.history"), icon: "history" } }}
      />
      <SwitchDaySheet open={switching} onClose={() => setSwitching(false)} />
    </>
  );
}

/** Почати (або продовжити) тренування й перейти в сесію. */
function useStart() {
  const { mutate } = useSport();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async (input: { dayId?: string; free?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      await mutate("sport.workout.start", input);
      go({ tab: "session" });
    } catch (e) {
      console.error("sport: start failed", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { start, error, busy };
}

function Hero({
  q,
  onSwitch,
}: {
  q: ReturnType<typeof useCommand<TodayResult>>;
  onSwitch: () => void;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { name } = useNames();
  const { start, error, busy } = useStart();
  const d = q.data;
  const active = d?.active ?? null;
  const now = useNow(1000, Boolean(active));
  // Хоткей S — почати/продовжити (лише ПК).
  useEffect(() => {
    if (layout !== "expanded" || !d) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== "s" && e.key !== "S") return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [role=dialog]"))
        return;
      if (active) go({ tab: "session" });
      else if (d.status === "train" && d.day) void start({ dayId: d.day.id });
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  });

  let content: ReactNode;
  if (q.status === "error") {
    content = (
      <>
        <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
        <Button variant="secondary" icon="add" onClick={() => void start({ free: true })}>
          {t("train.free")}
        </Button>
      </>
    );
  } else if (!d) {
    content = (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="bg-hero-skeleton h-4 w-48" />
        <Skeleton className="bg-hero-skeleton h-11 w-40" />
        <Skeleton className="bg-hero-skeleton h-4 w-56" />
        <Skeleton className="bg-hero-skeleton h-24" />
        <Skeleton className="bg-hero-skeleton h-12 rounded-full" />
      </div>
    );
  } else if (d.status === "no_plan" && !active) {
    content = (
      <>
        <p className="t-label-sm opacity-80">{t("train.today")}</p>
        <h2 className="t-sp-hero">{t("train.noPlan")}</h2>
        <p className="t-body-md opacity-85">{t("train.noPlan.text")}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            className="h-12! rounded-full! px-6!"
            icon="play_arrow"
            disabled={busy}
            onClick={() => void start({ free: true })}
          >
            {t("train.free")}
          </Button>
          <Button
            variant="ghost"
            className="text-on-hero"
            icon="assignment"
            onClick={() => go({ tab: "plan", dayId: null })}
          >
            {t("nav.plan")}
          </Button>
        </div>
      </>
    );
  } else {
    const day = d.day;
    const weekLine =
      d.week && d.plan
        ? t(d.week.deload ? "train.weekDeload" : "train.week", {
            week: d.week.week,
            of: d.plan.lengthWeeks,
          })
        : null;
    const restDay = !active && (d.status === "rest" || d.status === "done");
    content = (
      <>
        <p className="t-label-sm opacity-80">
          {restDay
            ? t(d.status === "done" ? "train.doneToday" : "train.restToday")
            : t("train.today")}
          {weekLine ? ` · ${weekLine}` : ""}
        </p>
        {restDay ? (
          <RestDay d={d} onStart={(dayId) => void start({ dayId })} busy={busy} />
        ) : day ? (
          <>
            <h2 className="t-sp-hero">{name(day)}</h2>
            <DaySummary items={day.items} />
            {layout !== "compact-landscape" && <HeroItems items={day.items} />}
          </>
        ) : (
          <h2 className="t-sp-hero">{active?.title ?? t("train.free")}</h2>
        )}
        {!restDay && (
          <div className="flex items-center gap-3">
            {active ? (
              <Button
                variant="primary"
                className="h-14! flex-1 rounded-full! t-title-md"
                icon="play_arrow"
                onClick={() => go({ tab: "session" })}
              >
                {t("train.continue", { time: elapsed(now - (active.startedAt ?? now)) })}
              </Button>
            ) : (
              <Button
                variant="primary"
                className="h-14! flex-1 rounded-full! t-title-md"
                icon="play_arrow"
                disabled={busy || !day}
                onClick={() => day && void start({ dayId: day.id })}
              >
                {t("train.start")}
                <Keycap className="ml-1 border-on-surface-variant! bg-transparent! text-on-surface-variant!">
                  S
                </Keycap>
              </Button>
            )}
            {!active && (
              <IconButton
                icon="swap_horiz"
                label={t("train.switch")}
                variant="secondary"
                className="size-14! rounded-full!"
                onClick={onSwitch}
              />
            )}
          </div>
        )}
      </>
    );
  }
  return (
    <section className="bg-hero flex flex-col gap-4 px-5 pt-6 pb-6" aria-label={t("train.today")}>
      {content}
      {error && <p className="t-body-md rounded-md bg-bg px-3 py-2 text-on-surface">{error}</p>}
    </section>
  );
}

function RestDay({
  d,
  onStart,
  busy,
}: {
  d: TodayResult;
  onStart: (dayId: string) => void;
  busy: boolean;
}) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const next = d.next;
  return (
    <>
      <h2 className="t-sp-hero">
        {t(d.status === "done" ? "train.doneTitle" : "train.restTitle")}
      </h2>
      {next && (
        <p className="t-body-lg opacity-90">
          {t("train.next", {
            when: next.date ? weekdayShort(next.date, locale) : "",
            name: name(next),
          })}
        </p>
      )}
      {next && (
        <Button
          variant="outline"
          className="h-12! self-start rounded-full! border-on-surface! px-5! text-on-hero! hover:bg-hero-chip!"
          icon="fitness_center"
          disabled={busy}
          onClick={() => onStart(next.dayId)}
        >
          {t("train.anyway")}
        </Button>
      )}
    </>
  );
}

type DayItems = NonNullable<TodayResult["day"]>["items"];

function DaySummary({ items }: { items: DayItems }) {
  const { t } = useI18n();
  const ex = useExercises(items.map((i) => i.exerciseKey));
  const muscles = dayMuscles(items, ex).ranked.slice(0, 3);
  return (
    <p className="t-body-lg opacity-90">
      {[
        t("train.exercises", { n: items.length }),
        t("train.minutes", { n: estimateMinutes(items) }),
        muscles.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
      ]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}

function HeroItems({ items }: { items: DayItems }) {
  const { t } = useI18n();
  const { ex } = useNames();
  const { w, unitLabel } = useWeight();
  const exercises = useExercises(items.map((i) => i.exerciseKey));
  const short = (key: string, fallback: string) => {
    const e = exercises.get(key);
    return (ex(e, fallback).split(" ")[0] ?? fallback).toLowerCase();
  };
  return (
    <ul className="flex flex-col gap-2">
      {groupItems(items).map((g) => {
        const first = g.items[0];
        if (!first) return null;
        const load = first.suggestion.loadG;
        const target = `${first.suggestion.sets} × ${first.repsMin ?? ""}${first.repsMax && first.repsMax !== first.repsMin ? `–${first.repsMax}` : ""}`;
        const label =
          g.label && g.items.length > 1
            ? t("train.superset", {
                names: g.items.map((i) => short(i.exerciseKey, ex(i))).join(" + "),
              })
            : ex(first);
        return (
          <li key={first.id} className="t-body-lg flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{label}</span>
            <span className="shrink-0 tabular-nums opacity-90">
              {target}
              {load && g.items.length === 1 ? ` · ${w(load)} ${unitLabel}` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const STRIP_CLASS: Record<string, string> = {
  done: "bg-accent text-on-accent",
  today: "bg-on-surface text-bg",
  missed: "border border-danger text-danger",
  skipped: "border border-dashed border-outline text-on-surface-muted",
  planned: "border border-outline text-on-surface",
  rest: "bg-surface-high text-on-surface-muted",
};

function WeekStrip({ q }: { q: ReturnType<typeof useCommand<TodayResult>> }) {
  const { t, locale } = useI18n();
  const { mutate } = useSport();
  const d = q.data;
  const strip = d?.strip ?? [];
  const missedDays = strip.filter((s) => s.state === "missed");
  return (
    <Section
      title={t("train.thisWeek")}
      aside={
        <a href={href({ tab: "plan", dayId: null })} className="t-label-lg text-accent">
          {t("nav.plan")}
        </a>
      }
    >
      {q.status === "error" ? (
        <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
      ) : !d ? (
        <div className="flex justify-between gap-2" aria-busy>
          {Array.from({ length: 7 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: статичний скелетон
            <Skeleton key={i} className="size-11 rounded-full" />
          ))}
        </div>
      ) : strip.length === 0 ? (
        <p className="t-body-md text-on-surface-variant">{t("train.noPlan.text")}</p>
      ) : (
        <>
          <ol className="grid grid-cols-7 gap-1 rounded-xl bg-surface p-3">
            {strip.map((s) => (
              <li key={s.date} className="flex flex-col items-center gap-1.5">
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-full t-label-lg tabular-nums",
                    STRIP_CLASS[s.state],
                  )}
                  title={t(`strip.${s.state}` as MessageKey)}
                >
                  {Number(s.date.slice(8))}
                </span>
                <span className="t-body-md text-on-surface-variant">
                  {weekdayShort(s.date, locale)}
                </span>
                <span className="sr-only">{t(`strip.${s.state}` as MessageKey)}</span>
              </li>
            ))}
          </ol>
          {missedDays.length > 0 && (
            <ul className="flex flex-col gap-2">
              {missedDays.map((s) => (
                <li
                  key={s.date}
                  className="flex items-center gap-3 rounded-lg border border-danger/50 px-3 py-2"
                >
                  <Icon name="event_busy" className="text-danger" />
                  <span className="t-body-md flex-1">
                    {t("train.missed", { date: shortDate(s.date, locale) })}
                  </span>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void Promise.all(
                        s.dayIds.map((dayId) =>
                          mutate("sport.workout.skip", { dayId, date: s.date }),
                        ),
                      ).catch((e: unknown) => console.error("sport: skip failed", e))
                    }
                  >
                    {t("train.skip")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

function LastWorkout({ q }: { q: ReturnType<typeof useCommand<TodayResult>> }) {
  const { t, locale } = useI18n();
  const last = q.data?.last ?? null;
  const details = useWorkoutDetails(last ? [last.id] : []);
  if (!last) return null;
  const det = details.get(last.id);
  const prs = det ? majorPrs(det.prs) : 0;
  const parts = [
    shortDate(last.localDate, locale),
    det?.durationMs ? t("unit.min", { n: minutes(det.durationMs) }) : null,
    prs ? t("train.prs", { n: prs }) : null,
  ].filter(Boolean);
  return (
    <a
      href={href({ tab: "workout", id: last.id })}
      className="flex min-h-16 items-center gap-4 rounded-lg transition-state hover:bg-surface"
    >
      <IconTile icon="fitness_center" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-md truncate">{t("train.last", { name: last.title })}</span>
        <span className="t-body-md truncate text-on-surface-variant">{parts.join(" · ")}</span>
      </span>
      <Icon name="chevron_right" className="text-on-surface-variant" />
    </a>
  );
}

function WeekTiles({
  q,
  today,
  plannedDays,
}: {
  q: ReturnType<typeof useCommand<WorkoutList>>;
  today: string;
  plannedDays: number | null;
}) {
  const { t } = useI18n();
  const { ton, tonLabel } = useWeight();
  const weekStart = weekStartOf(today, 1);
  const prevStart = addDays(weekStart, -7);
  const done = (q.data?.items ?? []).filter((w) => w.status === "done");
  const thisWeek = done.filter((w) => w.localDate >= weekStart);
  // Порівняння з тим самим відрізком минулого тижня (сьогоднішній день — лише якщо вже тренувались).
  const trainedToday = thisWeek.some((w) => w.localDate === today);
  const lastWeekSameDay = done.filter(
    (w) =>
      w.localDate >= prevStart &&
      (trainedToday ? w.localDate <= addDays(today, -7) : w.localDate < addDays(today, -7)),
  );
  const details = useWorkoutDetails(thisWeek.map((w) => w.id));
  const vol = thisWeek.reduce((s, w) => s + w.volume, 0);
  const prevVol = lastWeekSameDay.reduce((s, w) => s + w.volume, 0);
  const prs = [...details.values()].reduce((s, d) => s + majorPrs(d.prs), 0);
  if (q.status === "error") return null;
  if (!q.data) {
    return (
      <div className="grid grid-cols-3 gap-3" aria-busy>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  const change = prevVol > 0 ? Math.round(((vol - prevVol) / prevVol) * 100) : null;
  return (
    <div className="grid grid-cols-3 gap-3">
      <Tile
        label={t("tile.workouts")}
        value={thisWeek.length}
        unit={plannedDays ? `/${plannedDays}` : undefined}
      />
      <Tile
        label={t("tile.volume")}
        value={ton(vol)}
        unit={tonLabel}
        caption={change !== null ? `${change > 0 ? "+" : ""}${change} %` : undefined}
      />
      <Tile label={t("tile.prs")} value={prs} accent={prs > 0} />
    </div>
  );
}

/** Теплокарта регулярності: тижні × дні, крок тепла — за обсягом дня. */
function Consistency({
  q,
  today,
}: {
  q: ReturnType<typeof useCommand<WorkoutList>>;
  today: string;
}) {
  const { t, locale } = useI18n();
  const byDate = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of q.data?.items ?? []) {
      if (w.status === "done") m.set(w.localDate, (m.get(w.localDate) ?? 0) + w.volume);
    }
    return m;
  }, [q.data]);
  if (!q.data) return <Skeleton className="h-40" />;
  const max = Math.max(1, ...byDate.values());
  const start = addDays(weekStartOf(today, 1), -7 * (HEAT_WEEKS - 1));
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const HEAT = [
    "bg-(--c-heat-0)",
    "bg-(--c-heat-1)",
    "bg-(--c-heat-2)",
    "bg-(--c-heat-3)",
    "bg-(--c-heat-4)",
  ];
  return (
    <Section
      title={t("train.consistency")}
      aside={
        <span className="t-body-md text-on-surface-variant">
          {t("train.weeks", { weeks: HEAT_WEEKS })}
        </span>
      }
    >
      <div
        className="grid grid-flow-col grid-rows-7 gap-1"
        role="img"
        aria-label={t("train.consistency.aria", { n: byDate.size, weeks: HEAT_WEEKS })}
      >
        {Array.from({ length: HEAT_WEEKS * 7 }, (_, i) => {
          const date = addDays(start, i);
          const v = byDate.get(date) ?? 0;
          return (
            <span
              key={date}
              title={`${shortDate(date, locale)}${v ? "" : ""}`}
              className={cn(
                "aspect-square rounded-[3px]",
                date > today ? "bg-transparent" : HEAT[level(v)],
              )}
            />
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-1.5 t-body-md text-on-surface-variant">
        {t("train.less")}
        {HEAT.map((c) => (
          <span key={c} className={cn("size-3 rounded-[3px]", c)} />
        ))}
        {t("train.more")}
      </div>
    </Section>
  );
}

function History({ q }: { q: ReturnType<typeof useCommand<WorkoutList>> }) {
  const { t, locale } = useI18n();
  const { ton, tonLabel } = useWeight();
  const [limit, setLimit] = useState(8);
  const items = (q.data?.items ?? []).filter((w) => w.status === "done" || w.status === "skipped");
  const page = items.slice(0, limit);
  const details = useWorkoutDetails(page.filter((w) => w.status === "done").map((w) => w.id));
  return (
    <Section title={t("train.history")}>
      {q.status === "error" ? (
        <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
      ) : !q.data ? (
        <div className="flex flex-col gap-3" aria-busy>
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="fitness_center" title={t("train.history.empty")} />
      ) : (
        <ul className="flex flex-col">
          {page.map((w) => {
            const det = details.get(w.id);
            const pr = det ? majorPrs(det.prs) > 0 : false;
            const skipped = w.status === "skipped";
            return (
              <li key={w.id}>
                <a
                  href={href({ tab: "workout", id: w.id })}
                  className="flex min-h-16 items-center gap-4 rounded-md py-2 transition-state hover:bg-surface"
                >
                  <IconTile icon={skipped ? "event_busy" : "fitness_center"} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-title-md truncate">{w.title}</span>
                    <span className="t-body-md truncate text-on-surface-variant">
                      {[
                        shortDate(w.localDate, locale),
                        skipped
                          ? t("train.skipped")
                          : w.durationMs
                            ? t("unit.min", { n: minutes(w.durationMs) })
                            : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {!skipped && (
                    <span className="flex shrink-0 flex-col items-end">
                      <span className="t-title-md tabular-nums">
                        {ton(w.volume)} <span className="t-body-md">{tonLabel}</span>
                      </span>
                      {pr && <span className="t-body-md text-accent">{t("train.pr")}</span>}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > limit && (
        <Button variant="ghost" className="self-center" onClick={() => setLimit((l) => l + 12)}>
          {t("train.more.history")}
        </Button>
      )}
    </Section>
  );
}

function SwitchDaySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { name } = useNames();
  const plan = useCommand<PlanDetail | null>("sport.plan.active", open ? {} : null);
  const { start, error, busy } = useStart();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("train.switch")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-2">
        {plan.status === "loading" && <Skeleton className="h-32" />}
        {plan.status === "error" && (
          <ErrorCard title={t("state.error")} message={plan.message} onRetry={plan.retry} />
        )}
        {plan.data?.days.map((d) => (
          <button
            key={d.id}
            type="button"
            disabled={busy}
            onClick={() => void start({ dayId: d.id })}
            className="flex min-h-14 items-center gap-3 rounded-lg bg-surface-high px-4 text-left transition-state hover:bg-surface-highest"
          >
            <Icon name="fitness_center" className="text-on-surface-variant" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-title-md">{name(d)}</span>
              <span className="t-body-md truncate text-on-surface-variant">
                {t("train.exercises", { n: d.items.length })} ·{" "}
                {t("train.minutes", { n: estimateMinutes(d.items) })}
              </span>
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void start({ free: true })}
          className="flex min-h-14 items-center gap-3 rounded-lg border border-outline-variant px-4 text-left transition-state hover:bg-surface-high"
        >
          <Icon name="add" />
          <span className="t-title-md">{t("train.free")}</span>
        </button>
        {error && <p className="t-body-md text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
