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
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { useMemo, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { levelsOf } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { DayFigures, ExerciseThumb, FigurePair } from "../../shared/Figure";
import {
  capitalize,
  clock,
  dayMonth,
  longDate,
  num,
  repsRange,
  weekdayFull,
} from "../../shared/format";
import { useExercises, useNames } from "../../shared/hooks";
import { dayMuscles, estimateMinutes, groupItems, NEW_ITEM } from "../../shared/plan";
import { RoundButton, StudioScreen, useTop } from "../../shared/studio";
import { BigButton, ErrorCard, Section, useWeight } from "../../shared/ui";
import { ExercisePicker } from "./ExercisePicker";
import { DaySheet, ItemSheet, PlanMenu } from "./PlanEdit";
import { WeekChips } from "./PlanHero";

/** Вкладка «План» і день плану; `planId` — чернетка чи архівний план. */
export function PlanScreen({ dayId, planId }: { dayId: string | null; planId?: string }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const wide = layout === "expanded";
  const { name } = useNames();
  const planQ = useCommand<PlanDetail | null>(
    planId ? "sport.plan.get" : "sport.plan.active",
    planId ? { id: planId } : {},
  );
  const todayQ = useCommand<TodayResult>("sport.workout.today", {});
  const plan = planQ.data ?? null;
  const today = plan?.status === "active" ? todayQ.data : undefined;
  const [menu, setMenu] = useState(false);
  const planRoute = { tab: "plan" as const, dayId: null, ...(planId ? { planId } : {}) };
  const add = (
    <RoundButton icon="add" label={t("new.title")} onClick={() => go({ tab: "plan-new" })} />
  );
  const back = planId ? (
    <RoundButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() => go({ tab: "plan", dayId: null })}
    />
  ) : undefined;

  if (planQ.status === "error") {
    return (
      <StudioScreen
        title={t("plan.title")}
        back={back}
        sheet={<ErrorCard title={t("state.error")} message={planQ.message} onRetry={planQ.retry} />}
      />
    );
  }
  if (planQ.status === "loading") {
    return (
      <StudioScreen
        title={t("plan.title")}
        back={back}
        busy
        dark={
          <div className="flex flex-col gap-3" aria-busy>
            <Skeleton className="h-11" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        }
      />
    );
  }
  if (!plan) {
    return (
      <StudioScreen
        title={t("plan.title")}
        back={back}
        actions={add}
        sheet={
          planId ? (
            <EmptyState icon="event_busy" title={t("plan.missing")} />
          ) : (
            <div className="flex flex-col gap-8">
              <NoPlan />
              <OtherPlans />
            </div>
          )
        }
      />
    );
  }

  // Телефон і планшет: день — окремий екран зі стрілкою назад.
  if (dayId && !wide) {
    const day = plan.days.find((d) => d.id === dayId);
    return day ? (
      <DayScreen day={day} plan={plan} onBack={() => go(planRoute)} />
    ) : (
      <StudioScreen
        title={t("plan.day")}
        back={
          <RoundButton icon="arrow_back" label={t("common.back")} onClick={() => go(planRoute)} />
        }
        sheet={<EmptyState icon="event_busy" title={t("plan.dayMissing")} />}
      />
    );
  }

  const week = today?.week?.week ?? null;
  const deload = plan.weeks.filter((w) => w.deload).map((w) => w.week);
  const selected = wide
    ? (plan.days.find((d) => d.id === (dayId ?? today?.day?.id)) ?? plan.days[0] ?? null)
    : null;
  const rule = ruleName(plan.progression, t);
  return (
    <>
      <StudioScreen
        title={name(plan)}
        sub={[
          plan.status === "active" ? null : t(`plan.status.${plan.status}` as MessageKey),
          t("plan.daysPerWeek", { n: plan.daysPerWeek ?? plan.days.length }),
          rule,
          plan.startDate && plan.status === "active"
            ? t("plan.since", { date: dayMonth(plan.startDate, locale) })
            : null,
        ]
          .filter((x): x is string => Boolean(x))
          .map((x, i) => (i === 0 ? capitalize(x) : x))
          .join(", ")}
        back={back}
        actions={
          <>
            {!planId && add}
            <RoundButton
              icon="more_horiz"
              label={t("planMenu.label")}
              onClick={() => setMenu(true)}
            />
          </>
        }
        dark={
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <WeekChips lengthWeeks={plan.lengthWeeks} weeks={plan.weeks} current={week} />
              <p className="t-body-md text-on-surface-variant">
                {[
                  week !== null
                    ? t("plan.weekOf", { n: week, of: plan.lengthWeeks })
                    : t("plan.weeks", { n: plan.lengthWeeks }),
                  deload.length ? t("plan.deload", { weeks: deload.join(", ") }) : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </p>
            </div>
            <PlanActions plan={plan} />
            <Days plan={plan} today={today} selected={selected?.id ?? null} />
            {!planId && <OtherPlans />}
          </div>
        }
        sheet={selected ? <DayPanel key={selected.id} day={selected} plan={plan} /> : undefined}
      />
      <PlanMenu plan={plan} open={menu} onClose={() => setMenu(false)} />
    </>
  );
}

/** «7 вправ, 58 хвилин». */
function useDayMeta() {
  const { t, locale } = useI18n();
  return (day: PlanDayView, weekday = true) =>
    [
      weekday && day.weekday ? capitalize(weekdayFull(day.weekday, locale)) : null,
      t("train.exercises", { n: day.items.length }),
      day.items.length ? t("train.minutes", { n: estimateMinutes(day.items) }) : null,
    ]
      .filter(Boolean)
      .join(", ");
}

/** М'язи дня плану: рівні й підходи для виносок. */
function useDayFigure(day: PlanDayView) {
  const exercises = useExercises(day.items.map((i) => i.exerciseKey));
  return useMemo(() => {
    const m = dayMuscles(day.items, exercises);
    return { exercises, ...m, levels: levelsOf(m.primary, m.secondary) };
  }, [day.items, exercises]);
}

/** День плану на телефоні: пара фігур із м'язами дня, нижче вправи. */
function DayScreen({
  day,
  plan,
  onBack,
}: {
  day: PlanDayView;
  plan: PlanDetail;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const meta = useDayMeta();
  useTop();
  const fig = useDayFigure(day);
  const [edit, setEdit] = useState(false);
  return (
    <>
      <StudioScreen
        title={name(day)}
        sub={meta(day)}
        back={<RoundButton icon="arrow_back" label={t("common.back")} onClick={onBack} />}
        actions={
          <RoundButton icon="more_horiz" label={t("day.edit")} onClick={() => setEdit(true)} />
        }
        stage={
          <FigurePair
            levels={fig.levels}
            callouts={fig.ranked
              .slice(0, 6)
              .map((m) => ({ muscle: m, value: num(fig.sets.get(m) ?? 0, locale, 1) }))}
            label={t("plan.musclesAria", {
              list: fig.ranked.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
            })}
          />
        }
        stageClass="h-[42dvh]"
        sheet={<DayDetail day={day} plan={plan} />}
      />
      <DaySheet day={day} plan={plan} open={edit} onClose={() => setEdit(false)} />
    </>
  );
}

/** День плану в панелі ПК. */
function DayPanel({ day, plan }: { day: PlanDayView; plan: PlanDetail }) {
  const { t } = useI18n();
  const { name } = useNames();
  const meta = useDayMeta();
  const [edit, setEdit] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="t-headline-lg">{name(day)}</h2>
          <p className="t-body-md mt-1 text-on-surface-variant">{meta(day)}</p>
        </div>
        <IconButton icon="edit" label={t("day.edit")} onClick={() => setEdit(true)} />
      </div>
      <DayDetail day={day} plan={plan} />
      <DaySheet day={day} plan={plan} open={edit} onClose={() => setEdit(false)} />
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
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="primary"
            icon="auto_awesome"
            onClick={() => go({ tab: "plan-template", step: 1 })}
          >
            {t("new.ai")}
          </Button>
          <Button variant="secondary" icon="list_alt" onClick={() => go({ tab: "plan-new" })}>
            {t("plan.empty.starter")}
          </Button>
          <Button
            variant="ghost"
            icon="play_arrow"
            onClick={() =>
              void mutate("sport.workout.start", { free: true })
                .then(() => go({ tab: "session" }))
                .catch((e: unknown) => console.error("sport: start failed", e))
            }
          >
            {t("train.free")}
          </Button>
        </div>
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

/** Чернетка й архів: зробити активним або повернути. */
function PlanActions({ plan }: { plan: PlanDetail }) {
  const { t } = useI18n();
  const { mutate, readOnly } = useSport();
  const [error, setError] = useState<string | null>(null);
  if (plan.status === "active") return null;
  const fail = (e: unknown) => setError(errorMessage(e));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2.5">
        <BigButton
          disabled={readOnly}
          onClick={() =>
            void mutate("sport.plan.activate", { id: plan.id })
              .then(() => go({ tab: "plan", dayId: null }))
              .catch(fail)
          }
        >
          {t("preview.activate")}
        </BigButton>
        {plan.status === "archived" && (
          <BigButton
            outline
            disabled={readOnly}
            onClick={() =>
              void mutate("sport.plan.archive", { id: plan.id, archived: false }).catch(fail)
            }
          >
            {t("planMenu.restore")}
          </BigButton>
        )}
      </div>
      {error && (
        <p role="alert" className="t-body-md text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Days({
  plan,
  today,
  selected,
}: {
  plan: PlanDetail;
  today: TodayResult | undefined;
  selected: string | null;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useSport();
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const todayId = today?.status === "train" ? today.day?.id : null;
  const canAdd = plan.days.length < 7 && plan.status !== "archived";
  const addDay = () => {
    const n = plan.days.length + 1;
    const v = t("day.newName", { n });
    setAdding(true);
    setAddError(null);
    mutate<PlanDayView>("sport.plan.day.add", {
      planId: plan.id,
      name: v,
      nameUk: locale === "uk" ? v : null,
    })
      .then((d) =>
        go({ tab: "plan", dayId: d.id, ...(plan.status === "active" ? {} : { planId: plan.id }) }),
      )
      .catch((e: unknown) => setAddError(errorMessage(e)))
      .finally(() => setAdding(false));
  };
  return (
    <section className="flex flex-col gap-3" aria-label={t("plan.days")}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
        {plan.days.map((d) => (
          <DayRow
            key={d.id}
            day={d}
            plan={plan}
            isToday={d.id === todayId}
            selected={d.id === selected}
          />
        ))}
      </ul>
      {canAdd && (
        <Button
          variant="ghost"
          icon="add"
          className="h-11! self-start"
          disabled={adding || readOnly}
          onClick={addDay}
        >
          {t("day.add")}
        </Button>
      )}
      {addError && (
        <p role="alert" className="t-body-md text-danger">
          {addError}
        </p>
      )}
    </section>
  );
}

/** День у списку: маленька пара фігур, назва, коли й скільки. */
function DayRow({
  day,
  plan,
  isToday,
  selected,
}: {
  day: PlanDayView;
  plan: PlanDetail;
  isToday: boolean;
  selected: boolean;
}) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const { levels } = useDayFigure(day);
  const meta = useDayMeta();
  return (
    <li
      className={cn(
        "bg-glass relative flex min-h-28 items-center gap-4 rounded-tile pr-4 transition-state hover:brightness-125",
        selected && "outline-2 -outline-offset-2 outline-on-surface",
      )}
    >
      <DayFigures levels={levels} className="h-27 w-24" />
      <a
        href={href({
          tab: "plan",
          dayId: day.id,
          ...(plan.status === "active" ? {} : { planId: plan.id }),
        })}
        aria-current={selected ? "true" : undefined}
        className="flex min-w-0 flex-1 flex-col gap-0.5 py-3 after:absolute after:inset-0 after:content-['']"
      >
        <span className="t-headline-md">{name(day)}</span>
        {(day.weekday || isToday) && (
          <span className="t-body-md">
            {capitalize(
              [
                day.weekday ? weekdayFull(day.weekday, locale) : null,
                isToday ? t("plan.today") : null,
              ]
                .filter(Boolean)
                .join(", "),
            )}
          </span>
        )}
        <span className="t-body-md text-on-surface-variant">{meta(day, false)}</span>
      </a>
      {isToday && (
        <span className="relative z-10">
          <RoundButton
            solid
            icon="play_arrow"
            label={t("train.start")}
            onClick={() => go({ tab: "train" })}
          />
        </span>
      )}
    </li>
  );
}

function OtherPlans() {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const q = useCommand<PlanView[]>("sport.plan.list", {});
  const drafts = (q.data ?? []).filter((p) => p.status === "draft");
  const archived = (q.data ?? []).filter((p) => p.status === "archived");
  if (drafts.length + archived.length === 0) return null;
  const list = (title: string, plans: PlanView[]) =>
    plans.length > 0 && (
      <Section title={title}>
        <ul className="flex flex-col gap-2">
          {plans.map((p) => (
            <li key={p.id}>
              <a
                href={href({ tab: "plan", dayId: null, planId: p.id })}
                className="flex min-h-14 items-center gap-3 rounded-tile bg-surface px-4 py-3 transition-state hover:bg-surface-high"
              >
                <Icon
                  name={p.status === "archived" ? "inventory_2" : "edit_note"}
                  className="text-on-surface-variant"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-title-md truncate">{name(p)}</span>
                  <span className="t-body-md text-on-surface-variant">
                    {[
                      t(SOURCE_KEY[p.source]),
                      t("plan.daysPerWeek", { n: p.daysPerWeek ?? 0 }),
                      longDate(new Date(p.updatedAt).toISOString().slice(0, 10), locale),
                    ].join(", ")}
                  </span>
                </span>
                <Icon name="chevron_right" className="text-on-surface-muted" />
              </a>
            </li>
          ))}
        </ul>
      </Section>
    );
  return (
    <div className="flex flex-col gap-6">
      {list(t("plan.drafts"), drafts)}
      {list(t("plan.archive"), archived)}
    </div>
  );
}

/** Вправи дня, суперсети групою; ⋯ — вгору, вниз, прибрати. */
function DayDetail({ day, plan }: { day: PlanDayView; plan: PlanDetail }) {
  const { t } = useI18n();
  const exercises = useExercises(day.items.map((i) => i.exerciseKey));
  const { mutate } = useSport();
  const [menu, setMenu] = useState<PlanItemView | null>(null);
  const [editing, setEditing] = useState<PlanItemView | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = (e: ExerciseView) => {
    setBusy(true);
    setAddError(null);
    mutate<PlanItemView>("sport.plan.item.add", { dayId: day.id, exerciseKey: e.key, ...NEW_ITEM })
      .then((it) => {
        setAdding(false);
        setEditing(it);
      })
      .catch((err: unknown) => setAddError(errorMessage(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        {groupItems(day.items).map((g) =>
          g.label && g.items.length > 1 ? (
            <div
              key={g.items[0]?.id}
              className="flex flex-col border-b border-outline-variant py-2 last:border-b-0"
            >
              <span className="t-body-md pt-1 text-on-surface-variant">
                {t("plan.superset", { label: g.label })}
              </span>
              {g.items.map((it) => (
                <ItemRow
                  key={it.id}
                  item={it}
                  plan={plan}
                  exercise={exercises.get(it.exerciseKey)}
                  onMenu={() => setMenu(it)}
                  onEdit={() => setEditing(it)}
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
                onEdit={() => setEditing(it)}
              />
            ))
          ),
        )}
      </div>
      {day.items.length === 0 && (
        <p className="t-body-md text-on-surface-variant">{t("day.empty")}</p>
      )}
      <Button
        variant="outline"
        icon="add"
        className="h-(--sp-btn)! rounded-2xl! border-[1.5px]! border-outline!"
        disabled={day.items.length >= 15}
        onClick={() => setAdding(true)}
      >
        {t("day.addExercise")}
      </Button>
      <ItemMenu
        item={menu}
        day={day}
        onClose={() => setMenu(null)}
        onEdit={(it) => {
          setMenu(null);
          setEditing(it);
        }}
      />
      <ItemSheet item={editing} plan={plan} onClose={() => setEditing(null)} />
      <ExercisePicker
        open={adding}
        onClose={() => setAdding(false)}
        onPick={add}
        busy={busy}
        error={addError}
      />
    </div>
  );
}

function ItemRow({
  item,
  plan,
  exercise,
  onMenu,
  onEdit,
  inGroup,
}: {
  item: PlanItemView;
  plan: PlanDetail;
  exercise: ExerciseView | undefined;
  onMenu: () => void;
  onEdit: () => void;
  inGroup?: boolean;
}) {
  const { t } = useI18n();
  const { ex } = useNames();
  const { w, unitLabel } = useWeight();
  const rule = item.progression ?? plan.progression;
  const step = rule && "incrementG" in rule && rule.incrementG ? rule.incrementG : null;
  const facts = [
    item.rirMin !== null ? t("plan.rir", { n: repsRange(item.rirMin, item.rirMax) }) : null,
    item.restS !== null
      ? item.restS === 0
        ? t("plan.noRest")
        : t("plan.rest", { time: clock(item.restS) })
      : null,
    item.warmupSets > 0 ? t("plan.warmups", { n: item.warmupSets }) : null,
    item.technique && item.technique !== "normal"
      ? t(`technique.${item.technique}` as MessageKey)
      : null,
    step ? t("plan.step", { value: `${w(step)} ${unitLabel}` }) : null,
  ].filter((x): x is string => Boolean(x));
  return (
    <div
      className={cn(
        "flex items-center gap-1 py-2.5",
        !inGroup && "border-b border-outline-variant last:border-b-0",
      )}
    >
      <button
        type="button"
        onClick={onEdit}
        aria-label={t("item.editAria", { name: ex(exercise ?? item, item.exerciseKey) })}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left transition-state hover:opacity-70"
      >
        {exercise ? (
          <ExerciseThumb exercise={exercise} className="size-14" />
        ) : (
          <span className="bg-tile size-14 shrink-0 rounded-tile" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-title-md">{ex(exercise ?? item, item.exerciseKey)}</span>
          <span className="t-body-md text-on-surface-variant">{capitalize(facts.join(", "))}</span>
        </span>
        <span className="t-sp-num shrink-0 tabular-nums">
          {item.sets} × {repsRange(item.repsMin, item.repsMax)}
        </span>
      </button>
      <IconButton icon="more_vert" label={t("plan.itemMenu")} onClick={onMenu} />
    </div>
  );
}

function ItemMenu({
  item,
  day,
  onClose,
  onEdit,
}: {
  item: PlanItemView | null;
  day: PlanDayView;
  onClose: () => void;
  onEdit: (item: PlanItemView) => void;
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
          <button type="button" className={row} onClick={() => onEdit(item)}>
            <Icon name="tune" />
            {t("item.edit")}
          </button>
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
