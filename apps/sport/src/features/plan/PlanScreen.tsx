import type {
  ExerciseView,
  PlanDayView,
  PlanDetail,
  PlanItemView,
  PlanView,
  TodayResult,
} from "@study/sport-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  ScreenShell,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { BodyMap, levelsOf } from "../../shared/BodyMap";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { clock, dayMonth, longDate, repsRange, weekdayName } from "../../shared/format";
import { useExercises, useNames } from "../../shared/hooks";
import { dayMuscles, estimateMinutes, groupItems } from "../../shared/plan";
import { ErrorCard, Pill, Section, useWeight } from "../../shared/ui";

/** Вкладка План (екран 8) і день плану (екран 9). */
export function PlanScreen({ dayId }: { dayId: string | null }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { name } = useNames();
  const planQ = useCommand<PlanDetail | null>("sport.plan.active", {});
  const todayQ = useCommand<TodayResult>("sport.workout.today", {});
  const plan = planQ.data ?? null;
  const day = plan?.days.find((d) => d.id === dayId) ?? null;

  // Телефон: день — окремий екран зі стрілкою назад.
  if (dayId && layout !== "expanded") {
    return (
      <ScreenShell
        header={{
          title: day ? name(day) : t("plan.day"),
          meta: day ? <DayMeta day={day} /> : undefined,
          back: (
            <IconButton
              icon="arrow_back"
              label={t("common.back")}
              onClick={() => go({ tab: "plan", dayId: null })}
            />
          ),
        }}
        primary={
          planQ.status === "error" ? (
            <ErrorCard title={t("state.error")} message={planQ.message} onRetry={planQ.retry} />
          ) : !plan ? (
            <DaySkeleton />
          ) : day ? (
            <DayDetail day={day} plan={plan} />
          ) : (
            <EmptyState icon="event_busy" title={t("plan.dayMissing")} />
          )
        }
      />
    );
  }

  let body: ReactNode;
  if (planQ.status === "error") {
    body = <ErrorCard title={t("state.error")} message={planQ.message} onRetry={planQ.retry} />;
  } else if (planQ.status === "loading") {
    body = (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  } else if (!plan) {
    body = <NoPlan />;
  } else {
    const card = <PlanCard plan={plan} today={todayQ.data} />;
    const days = (
      <Days
        plan={plan}
        today={todayQ.data}
        selected={
          layout === "expanded" ? (dayId ?? todayQ.data?.day?.id ?? plan.days[0]?.id ?? null) : null
        }
        grid={layout === "expanded"}
      />
    );
    const others = <OtherPlans />;
    body =
      layout === "compact" || layout === "expanded" ? (
        <div className="flex flex-col gap-6">
          {card}
          {days}
          {others}
        </div>
      ) : (
        <div className="grid grid-cols-2 items-start gap-6">
          <div className="flex flex-col gap-6">
            {card}
            {others}
          </div>
          {days}
        </div>
      );
  }

  const selected =
    layout === "expanded" && plan
      ? (plan.days.find((d) => d.id === (dayId ?? todayQ.data?.day?.id)) ?? plan.days[0] ?? null)
      : null;
  return (
    <ScreenShell
      header={{ title: t("plan.title"), large: true }}
      primary={body}
      tertiary={
        selected && plan ? (
          <div className="flex flex-col gap-4 rounded-xl bg-surface p-5">
            <div className="flex flex-col gap-1">
              <h2 className="t-headline-md">{name(selected)}</h2>
              <p className="t-body-md text-on-surface-variant">
                <DayMeta day={selected} />
              </p>
            </div>
            <DayDetail day={selected} plan={plan} />
          </div>
        ) : undefined
      }
      tabs={{ tertiary: { label: t("plan.day"), icon: "view_day" } }}
    />
  );
}

function DayMeta({ day }: { day: PlanDayView }) {
  const { t, locale } = useI18n();
  return (
    <>
      {[
        day.weekday ? weekdayName(day.weekday, locale) : null,
        t("train.exercises", { n: day.items.length }),
        t("train.minutes", { n: estimateMinutes(day.items) }),
      ]
        .filter(Boolean)
        .join(" · ")}
    </>
  );
}

function DaySkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <Skeleton className="h-20" />
      <Skeleton className="h-20" />
      <Skeleton className="h-20" />
    </div>
  );
}

function NoPlan() {
  const { t } = useI18n();
  const { mutate } = useSport();
  return (
    <EmptyState
      icon="assignment"
      title={t("plan.empty")}
      description={t("plan.empty.text")}
      action={
        <Button
          variant="secondary"
          icon="play_arrow"
          onClick={() =>
            void mutate("sport.workout.start", { free: true })
              .then(() => go({ tab: "session" }))
              .catch((e: unknown) => console.error("sport: start failed", e))
          }
        >
          {t("train.free")}
        </Button>
      }
    />
  );
}

const SOURCE_KEY: Record<PlanView["source"], MessageKey> = {
  llm: "plan.source.llm",
  starter: "plan.source.starter",
  manual: "plan.source.manual",
  agent: "plan.source.agent",
};

function ruleName(p: PlanView["progression"], t: (k: MessageKey) => string): string | null {
  if (!p) return null;
  return t(`rule.${p.type}Long` as MessageKey);
}

function PlanCard({ plan, today }: { plan: PlanDetail; today: TodayResult | undefined }) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const current = today?.week?.week ?? null;
  const facts = [
    t("plan.daysPerWeek", { n: plan.daysPerWeek ?? plan.days.length }),
    t("plan.weeks", { n: plan.lengthWeeks }),
    ruleName(plan.progression, t),
  ].filter(Boolean);
  return (
    <section
      className="bg-hero-sp flex flex-col gap-4 rounded-xl p-5"
      aria-label={t("plan.active")}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="t-label-sm opacity-85">
          {t("plan.active")} · {t(SOURCE_KEY[plan.source])}
        </span>
        {plan.startDate && (
          <span className="t-label-sm opacity-85">
            {t("plan.since", { date: dayMonth(plan.startDate, locale) })}
          </span>
        )}
      </div>
      <h2 className="t-headline-lg">{name(plan)}</h2>
      <p className="t-body-lg opacity-90">{facts.join(" · ")}</p>
      <ol className="flex gap-2" aria-label={t("plan.weekStrip")}>
        {Array.from({ length: plan.lengthWeeks }, (_, i) => i + 1).map((n) => {
          const spec = plan.weeks.find((w) => w.week === n);
          const deload = spec?.deload === true;
          const state =
            current === null ? "next" : n < current ? "done" : n === current ? "now" : "next";
          return (
            <li
              key={n}
              aria-current={state === "now" ? "step" : undefined}
              className={cn(
                "flex h-11 flex-1 items-center justify-center rounded-md t-label-lg tabular-nums",
                state === "now"
                  ? "bg-on-hero text-bg"
                  : state === "done"
                    ? "bg-hero-chip text-on-hero"
                    : deload
                      ? "border border-on-surface-variant text-on-hero"
                      : "bg-bg/60 text-on-hero",
              )}
            >
              {deload ? `${n} · D` : n}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Days({
  plan,
  today,
  selected,
  grid,
}: {
  plan: PlanDetail;
  today: TodayResult | undefined;
  selected: string | null;
  grid: boolean;
}) {
  const { t, locale } = useI18n();
  const { name, ex } = useNames();
  const todayId = today?.status === "train" ? today.day?.id : null;
  return (
    <Section
      title={t("plan.days")}
      aside={
        today?.week ? (
          <span className="t-label-sm text-on-surface-variant">
            {t("plan.weekN", { n: today.week.week })}
          </span>
        ) : undefined
      }
    >
      <ul className={cn("gap-3", grid ? "grid grid-cols-2" : "flex flex-col")}>
        {plan.days.map((d) => {
          const isToday = d.id === todayId;
          const isSel = d.id === selected;
          return (
            <li key={d.id}>
              <a
                href={href({ tab: "plan", dayId: d.id })}
                aria-current={isSel ? "true" : undefined}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border bg-surface p-4 transition-state hover:bg-surface-high",
                  isToday ? "border-accent" : isSel ? "border-on-surface" : "border-transparent",
                )}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="t-title-lg">{name(d)}</span>
                  <span className="t-body-md text-on-surface-variant">
                    {[
                      d.weekday ? weekdayName(d.weekday, locale) : null,
                      isToday ? t("plan.today") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {d.items.slice(0, 2).map((it) => (
                  <span
                    key={it.id}
                    className="t-body-md flex justify-between gap-3 text-on-surface-variant"
                  >
                    <span className="truncate">{ex(it, it.exerciseKey)}</span>
                    <span className="shrink-0 tabular-nums">
                      {it.sets} × {repsRange(it.repsMin, it.repsMax)}
                    </span>
                  </span>
                ))}
                <span className="t-body-md flex justify-between gap-3 text-on-surface-variant">
                  <span>{d.items.length > 2 ? t("plan.more", { n: d.items.length - 2 }) : ""}</span>
                  <span>{t("train.minutes", { n: estimateMinutes(d.items) })}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function OtherPlans() {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const q = useCommand<PlanView[]>("sport.plan.list", {});
  const others = (q.data ?? []).filter((p) => p.status !== "active");
  if (others.length === 0) return null;
  return (
    <Section title={t("plan.others")}>
      <ul className="flex flex-col gap-2">
        {others.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3">
            <Icon
              name={p.status === "archived" ? "inventory_2" : "edit_note"}
              className="text-on-surface-variant"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-title-md truncate">{name(p)}</span>
              <span className="t-body-md text-on-surface-variant">
                {t(p.status === "archived" ? "plan.archived" : "plan.draft")} ·{" "}
                {longDate(new Date(p.updatedAt).toISOString().slice(0, 10), locale)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Екран 9: вправи дня з бейджами, суперсети групою; ⋯ — вгору/вниз/прибрати. */
function DayDetail({ day, plan }: { day: PlanDayView; plan: PlanDetail }) {
  const { t } = useI18n();
  const exercises = useExercises(day.items.map((i) => i.exerciseKey));
  const muscles = dayMuscles(day.items, exercises);
  const [menu, setMenu] = useState<PlanItemView | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        {groupItems(day.items).map((g) =>
          g.label && g.items.length > 1 ? (
            <div key={g.items[0]?.id} className="my-2 flex flex-col border-l-2 border-accent pl-3">
              <span className="t-label-sm py-1 text-accent">
                {t("plan.superset", { label: g.label })}
              </span>
              {g.items.map((it) => (
                <ItemRow
                  key={it.id}
                  item={it}
                  plan={plan}
                  exercise={exercises.get(it.exerciseKey)}
                  onMenu={() => setMenu(it)}
                  inGroup
                />
              ))}
            </div>
          ) : (
            g.items.map((it) => (
              <ItemRow
                key={it.id}
                item={it}
                plan={plan}
                exercise={exercises.get(it.exerciseKey)}
                onMenu={() => setMenu(it)}
              />
            ))
          ),
        )}
      </div>
      {muscles.primary.length > 0 && (
        <Section title={t("plan.muscles")}>
          <div className="flex justify-center gap-6 rounded-xl bg-surface-low p-4">
            <BodyMap
              view="front"
              levels={levelsOf(muscles.primary, muscles.secondary)}
              width={104}
              label={t("plan.musclesAria", {
                list: muscles.ranked.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
              })}
            />
            <BodyMap
              view="back"
              levels={levelsOf(muscles.primary, muscles.secondary)}
              width={104}
            />
          </div>
        </Section>
      )}
      <ItemMenu item={menu} day={day} onClose={() => setMenu(null)} />
    </div>
  );
}

function ItemRow({
  item,
  plan,
  exercise,
  onMenu,
  inGroup,
}: {
  item: PlanItemView;
  plan: PlanDetail;
  exercise: ExerciseView | undefined;
  onMenu: () => void;
  inGroup?: boolean;
}) {
  const { t } = useI18n();
  const { ex } = useNames();
  const { w } = useWeight();
  const rule = item.progression ?? plan.progression;
  const step = rule && "incrementG" in rule && rule.incrementG ? rule.incrementG : null;
  const muscles = exercise
    ? [...exercise.primary, ...exercise.secondary]
        .slice(0, 3)
        .map((m) => t(`muscle.${m}` as MessageKey))
    : [];
  return (
    <div
      className={cn(
        "flex items-start gap-2 py-3",
        !inGroup && "border-b border-outline-variant last:border-b-0",
      )}
    >
      <Icon name="drag_indicator" className="mt-0.5 text-on-surface-muted" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-col">
          <span className="t-title-md">{ex(exercise ?? item, item.exerciseKey)}</span>
          {muscles.length > 0 && (
            <span className="t-body-md text-on-surface-variant">{muscles.join(" · ")}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Pill>
            {item.sets} × {repsRange(item.repsMin, item.repsMax)}
          </Pill>
          {item.rirMin !== null && <Pill>RIR {item.rirMin}</Pill>}
          {item.restS !== null &&
            (item.restS === 0 ? (
              <Pill outline>{t("plan.noRest")}</Pill>
            ) : (
              <Pill>{clock(item.restS)}</Pill>
            ))}
          {item.warmupSets > 0 && <Pill>{t("plan.warmups", { n: item.warmupSets })}</Pill>}
          {item.technique && item.technique !== "normal" && (
            <Pill outline>{t(`technique.${item.technique}` as MessageKey)}</Pill>
          )}
          {rule && rule.type !== "none" && (
            <Pill accent>
              {t(`rule.${rule.type}` as MessageKey).toLowerCase()}
              {step ? ` +${w(step)}` : ""}
            </Pill>
          )}
        </div>
      </div>
      <IconButton icon="more_vert" label={t("plan.itemMenu")} onClick={onMenu} />
    </div>
  );
}

function ItemMenu({
  item,
  day,
  onClose,
}: {
  item: PlanItemView | null;
  day: PlanDayView;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { mutate } = useSport();
  const { ex } = useNames();
  const [error, setError] = useState<string | null>(null);
  const idx = item ? day.items.findIndex((i) => i.id === item.id) : -1;
  const run = (id: string, input: unknown) =>
    mutate(id, input)
      .then(onClose)
      .catch((e: unknown) => setError(errorMessage(e)));
  const row =
    "flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left t-body-lg transition-state hover:bg-surface-high disabled:opacity-40";
  return (
    <Sheet
      open={item !== null}
      onOpenChange={(o) => {
        if (!o) {
          setError(null);
          onClose();
        }
      }}
      title={item ? ex(item, item.exerciseKey) : ""}
      description={t("plan.itemMenuHint")}
      closeLabel={t("common.close")}
    >
      {item && (
        <div className="flex flex-col">
          <button
            type="button"
            className={row}
            disabled={idx <= 0}
            onClick={() => void run("sport.plan.item.move", { id: item.id, position: idx - 1 })}
          >
            <Icon name="arrow_upward" />
            {t("plan.moveUp")}
          </button>
          <button
            type="button"
            className={row}
            disabled={idx >= day.items.length - 1}
            onClick={() => void run("sport.plan.item.move", { id: item.id, position: idx + 1 })}
          >
            <Icon name="arrow_downward" />
            {t("plan.moveDown")}
          </button>
          <button
            type="button"
            className={cn(row, "text-danger")}
            onClick={() => void run("sport.plan.item.delete", { id: item.id })}
          >
            <Icon name="delete" />
            {t("plan.remove")}
          </button>
          {error && <p className="t-body-md text-danger">{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
