import {
  addDays,
  type MuscleGroup,
  type PlanDetail,
  type TodayResult,
  type WorkoutDetail,
  type WorkoutView,
  weekStartOf,
} from "@study/sport-module";
import { Button, cn, Icon, Keycap, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { levelsOf } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { FigurePair } from "../../shared/Figure";
import {
  elapsed,
  longDate,
  minutes,
  num,
  repsRange,
  shortDate,
  todayLocal,
  weekdayShort,
} from "../../shared/format";
import { useExercises, useNames, useNow, useWorkoutDetails } from "../../shared/hooks";
import { dayMuscles, estimateMinutes, groupItems } from "../../shared/plan";
import { majorPrs } from "../../shared/prs";
import { Line, RoundButton, StudioScreen } from "../../shared/studio";
import { BigButton, ErrorCard, Section, useWeight } from "../../shared/ui";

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
/** Вправ у згорнутому списку на телефоні: кнопка «Почати» лишається на першому екрані. */
const SHORT_LIST = 2;

type TodayQuery = ReturnType<typeof useCommand<TodayResult>>;
type ListQuery = ReturnType<typeof useCommand<WorkoutList>>;

/** «Сьогодні»: фігура з м'язами дня, вправи й «Почати», нижче — тиждень і минулі тренування. */
export function TrainScreen({ settingsAction }: { settingsAction: ReactNode }) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const today = todayLocal();
  const from = addDays(weekStartOf(today, 1), -7 * (HEAT_WEEKS - 1));
  const q = useCommand<TodayResult>("sport.workout.today", {});
  const listQ = useCommand<WorkoutList>("sport.workout.list", { from, limit: 400 });
  const [switching, setSwitching] = useState(false);
  const d = q.data;
  const training = Boolean(d && (d.active || (d.status === "train" && d.day)));
  const items = training ? (d?.day?.items ?? []) : [];

  let title: string;
  if (!d) title = t("nav.train");
  else if (d.active) title = d.day && d.active.dayId === d.day.id ? name(d.day) : d.active.title;
  else if (d.status === "no_plan") title = t("train.noPlan");
  else if (d.status === "done") title = t("train.doneTitle");
  else if (d.status === "rest" || !d.day) title = t("train.restTitle");
  else title = name(d.day);

  const sub = [
    longDate(today, locale),
    items.length > 0 ? t("train.exercises", { n: items.length }) : null,
    items.length > 0 ? t("train.minutes", { n: estimateMinutes(items) }) : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <StudioScreen
        title={title}
        sub={sub}
        actions={
          <>
            <RoundButton
              icon="swap_horiz"
              label={t("train.switch")}
              onClick={() => setSwitching(true)}
            />
            {settingsAction}
          </>
        }
        stage={<Figure items={items} lastId={d && !training ? (d.last?.id ?? null) : null} />}
        stageClass="h-[44dvh] min-h-70"
        busy={!d && q.status !== "error"}
        sheet={
          <div className="flex flex-col gap-8">
            <Today q={q} />
            <WeekStrip q={q} />
            <History q={listQ} />
            <Consistency q={listQ} today={today} />
          </div>
        }
      />
      <SwitchDaySheet open={switching} onClose={() => setSwitching(false)} />
    </>
  );
}

/** М'язи дня; у день відпочинку — м'язи минулого тренування. */
function Figure({ items, lastId }: { items: DayItems; lastId: string | null }) {
  const { t, locale } = useI18n();
  const last = useWorkoutDetails(lastId ? [lastId] : []).get(lastId ?? "");
  const list = lastId ? workSets(last) : items;
  const exercises = useExercises(list.map((i) => i.exerciseKey));
  const m = dayMuscles(list, exercises);
  const levels = levelsOf(m.primary, m.secondary);
  const names = m.primary.map((x: MuscleGroup) => t(`muscle.${x}` as MessageKey)).join(", ");
  return (
    <FigurePair
      levels={levels}
      callouts={m.ranked
        .filter((x) => m.primary.includes(x))
        .slice(0, 5)
        .map((x) => ({ muscle: x, value: num(m.sets.get(x) ?? 0, locale, 1) }))}
      label={t(lastId ? "train.figureLast" : "train.figure", { list: names })}
    />
  );
}

const workSets = (d: WorkoutDetail | undefined) =>
  (d?.exercises ?? []).map((e) => ({ exerciseKey: e.exerciseKey, sets: e.workSets }));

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

type DayItems = NonNullable<TodayResult["day"]>["items"];

/** Вправи дня й головна дія. */
function Today({ q }: { q: TodayQuery }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { name } = useNames();
  const { start, error, busy } = useStart();
  const [all, setAll] = useState(false);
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
        <BigButton outline icon="add" onClick={() => void start({ free: true })}>
          {t("train.free")}
        </BigButton>
      </>
    );
  } else if (!d) {
    content = (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-(--sp-btn) rounded-2xl" />
      </div>
    );
  } else if (active) {
    content = (
      <>
        {d.day && active.dayId === d.day.id && (
          <DayList items={d.day.items} all={all} onAll={setAll} />
        )}
        <BigButton icon="play_arrow" onClick={() => go({ tab: "session" })}>
          {t("train.continue", { time: elapsed(now - (active.startedAt ?? now)) })}
        </BigButton>
      </>
    );
  } else if (d.status === "no_plan") {
    content = (
      <>
        <p className="t-body-lg text-on-surface-variant">{t("train.noPlan.text")}</p>
        <BigButton icon="add" onClick={() => go({ tab: "plan-new" })}>
          {t("new.title")}
        </BigButton>
        <BigButton outline disabled={busy} onClick={() => void start({ free: true })}>
          {t("train.free")}
        </BigButton>
      </>
    );
  } else if (d.status === "rest" || d.status === "done" || !d.day) {
    const next = d.next;
    const status = d.status === "done" ? t("train.doneToday") : t("train.restToday");
    content = (
      <>
        <div>
          <h2 className="t-headline-md">
            {next
              ? t("train.next", {
                  name: name(next),
                  when: next.date ? weekdayShort(next.date, locale).toLowerCase() : "",
                })
              : status}
          </h2>
          {d.last && (
            <p className="t-body-md mt-1 text-on-surface-variant">{t("train.lastFigure")}</p>
          )}
        </div>
        {next && (
          <BigButton outline disabled={busy} onClick={() => void start({ dayId: next.dayId })}>
            {t("train.anyway")}
          </BigButton>
        )}
      </>
    );
  } else {
    const day = d.day;
    content = (
      <>
        <DayList items={day.items} all={all} onAll={setAll} />
        <BigButton icon="play_arrow" disabled={busy} onClick={() => void start({ dayId: day.id })}>
          {t("train.start")}
          <Keycap className="ml-1 border-on-primary/40! bg-transparent! text-on-primary!">S</Keycap>
        </BigButton>
      </>
    );
  }
  return (
    <section className="flex flex-col gap-4" aria-label={t("train.today")}>
      {content}
      {error && (
        <p role="alert" className="t-body-md text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

function DayList({
  items,
  all,
  onAll,
}: {
  items: DayItems;
  all: boolean;
  onAll: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { ex } = useNames();
  const { w, unitLabel } = useWeight();
  const exercises = useExercises(items.map((i) => i.exerciseKey));
  const groups = groupItems(items);
  const cut = layout !== "expanded" && !all && groups.length > SHORT_LIST + 1;
  const shown = cut ? groups.slice(0, SHORT_LIST) : groups;
  const hidden = groups.slice(shown.length).reduce((s, g) => s + g.items.length, 0);
  const target = (i: DayItems[number]) => {
    const load = i.suggestion.loadG;
    return `${i.suggestion.sets} × ${repsRange(i.repsMin, i.repsMax)}${load ? `, ${w(load)} ${unitLabel}` : ""}`;
  };
  return (
    <ul className="-mt-2.5 flex flex-col">
      {shown.map((g) =>
        g.items.map((i, n) => (
          <Line
            key={i.id}
            title={ex(exercises.get(i.exerciseKey) ?? i, i.exerciseKey)}
            sub={
              g.items.length > 1 && n === 0
                ? t("plan.superset", { label: g.label ?? "" })
                : undefined
            }
            value={target(i)}
          />
        )),
      )}
      {cut && (
        <li>
          <button
            type="button"
            onClick={() => onAll(true)}
            className="t-body-md min-h-11 w-full text-left text-on-surface-variant transition-state hover:text-on-surface"
          >
            {t("train.moreExercises", { n: hidden })}
          </button>
        </li>
      )}
    </ul>
  );
}

const STRIP_CLASS: Record<string, string> = {
  done: "bg-load text-ink",
  today: "bg-primary text-on-primary",
  missed: "border-[1.5px] border-danger text-danger",
  skipped: "border-[1.5px] border-dashed border-outline text-on-surface-muted",
  planned: "border-[1.5px] border-on-surface text-on-surface",
  rest: "text-on-surface-muted",
};

function WeekStrip({ q }: { q: TodayQuery }) {
  const { t, locale } = useI18n();
  const { mutate } = useSport();
  const d = q.data;
  const strip = d?.strip ?? [];
  const missedDays = strip.filter((s) => s.state === "missed");
  return (
    <Section
      title={t("train.thisWeek")}
      aside={
        <a
          href={href({ tab: "plan", dayId: null })}
          className="t-label-lg flex min-h-11 items-center underline-offset-4 hover:underline"
        >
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
          <ol className="grid grid-cols-7 gap-1">
            {strip.map((s) => (
              <li key={s.date} className="flex flex-col items-center gap-1.5">
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-full t-sp-num tabular-nums",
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

/** Підсумок тижня й минулі тренування. */
function History({ q }: { q: ListQuery }) {
  const { t, locale } = useI18n();
  const { ton, tonLabel } = useWeight();
  const [limit, setLimit] = useState(3);
  const items = (q.data?.items ?? []).filter((w) => w.status === "done" || w.status === "skipped");
  const page = items.slice(0, limit);
  const details = useWorkoutDetails(page.filter((w) => w.status === "done").map((w) => w.id));
  return (
    <Section title={t("train.past")}>
      {q.status === "error" ? (
        <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
      ) : !q.data ? (
        <div className="flex flex-col gap-3" aria-busy>
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : items.length === 0 ? (
        <p className="t-body-md text-on-surface-variant">{t("train.history.empty")}</p>
      ) : (
        <ul className="flex flex-col">
          {page.map((w) => {
            const prs = majorPrs(details.get(w.id)?.prs ?? []);
            const skipped = w.status === "skipped";
            return (
              <Line
                key={w.id}
                href={href({ tab: "workout", id: w.id })}
                title={w.title}
                sub={[
                  shortDate(w.localDate, locale),
                  skipped
                    ? t("train.skipped")
                    : w.durationMs
                      ? t("unit.min", { n: minutes(w.durationMs) })
                      : null,
                  prs > 0 ? t("train.prs", { n: prs }) : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                value={skipped ? "–" : `${ton(w.volume)} ${tonLabel}`}
              />
            );
          })}
        </ul>
      )}
      {items.length > limit && (
        <Button variant="ghost" className="self-start" onClick={() => setLimit((l) => l + 12)}>
          {t("train.more.history")}
        </Button>
      )}
    </Section>
  );
}

/** Теплокарта регулярності: тижні × дні, крок тепла — за обсягом дня. */
function Consistency({ q, today }: { q: ListQuery; today: string }) {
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
    "bg-(--c-heat-empty)",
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
            className="flex min-h-14 items-center gap-3 rounded-xl bg-surface px-4 text-left transition-state hover:bg-surface-highest"
          >
            <Icon name="fitness_center" className="text-on-surface-variant" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-title-md">{name(d)}</span>
              <span className="t-body-md truncate text-on-surface-variant">
                {t("train.exercises", { n: d.items.length })},{" "}
                {t("train.minutes", { n: estimateMinutes(d.items) })}
              </span>
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void start({ free: true })}
          className="flex min-h-14 items-center gap-3 rounded-xl border border-outline px-4 text-left transition-state hover:bg-surface-high"
        >
          <Icon name="add" />
          <span className="t-title-md">{t("train.free")}</span>
        </button>
        {error && <p className="t-body-md text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
