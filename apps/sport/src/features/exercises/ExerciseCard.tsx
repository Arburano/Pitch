import { BodyFigure, type ClipId } from "@study/body3d/view";
import type { AnalyticsExercise, ExerciseView, MuscleGroup, PlanDetail } from "@study/sport-module";
import { Button, cn, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { useMemo, useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { exerciseShot } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { LegendDot, useStage } from "../../shared/Figure";
import { capitalize, dayMonth, weekdayFull } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { NEW_ITEM } from "../../shared/plan";
import { Line, RoundButton, StudioScreen, useTop } from "../../shared/studio";
import { BigButton, ErrorCard, Section, useSettings, useWeight } from "../../shared/ui";
import { ExerciseForm } from "./ExerciseForm";

/** Статичні пози: фаз немає. */
const HOLDS = new Set<ClipId>(["plank", "sidePlank", "singleLegBalance"]);

type ExerciseDetail = ExerciseView & { instructions: string[] };

function useExerciseDetail(key: string | null) {
  return useCommand<ExerciseDetail>("sport.exercise.get", key ? { key } : null);
}

/** Підказки техніки: наші українські (cue_uk) — реченнями; інакше англійські інструкції. */
function techniqueOf(e: ExerciseDetail, locale: "uk" | "en") {
  if (locale === "uk" && e.cueUk) {
    return {
      english: false,
      steps: e.cueUk
        .split(/(?<=[.!?])\s+|;\s*/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }
  return { english: locale === "uk", steps: e.instructions };
}

/** Робочі підходи тренування рядком: «80 × 8, 8, 8, 7» (однакова вага) або «80 × 8, 85 × 6». */
function setsLine(
  sets: AnalyticsExercise["recent"][number]["sets"],
  w: (g: number | null) => string,
) {
  const work = sets.filter((s) => s.kind === "work" || s.kind === "amrap");
  if (work.length === 0) return "";
  const loads = new Set(work.map((s) => s.loadG));
  if (loads.size === 1)
    return `${w(work[0]?.loadG ?? null)} × ${work.map((s) => s.reps ?? "–").join(", ")}`;
  return work.map((s) => `${w(s.loadG)} × ${s.reps ?? "–"}`).join(", ");
}

/** Мить руху для трьох фаз: початок, посередині, кінець. */
const PHASES = [0, 0.25, 0.5];

/** Картка вправи: фігура робить рух, нижче фази, техніка, останні тренування. */
export function ExerciseCard({ exerciseKey }: { exerciseKey: string }) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { w, e1, unitLabel } = useWeight();
  const settings = useSettings();
  const layout = useLayoutClass();
  const wide = layout === "expanded";
  const q = useExerciseDetail(exerciseKey);
  const e = q.data;
  const stats = useCommand<AnalyticsExercise>("sport.analytics.exercise", {
    key: exerciseKey,
    range: "all",
  });
  const [menu, setMenu] = useState(false);
  const [edit, setEdit] = useState(false);
  const [adding, setAdding] = useState(false);
  useTop();
  const muscles = (list: readonly MuscleGroup[]) =>
    list.map((m) => t(`muscle.${m}` as MessageKey)).join(", ");
  const name = e ? ex(e) : t("card.title");
  const shot = useMemo(() => (e ? exerciseShot(e) : null), [e]);
  const stage = useStage(
    shot,
    t("body3d.exerciseAria", { name, list: e ? muscles(e.primary) : "" }),
  );
  const back = (
    <RoundButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() => go({ tab: "exercises" })}
    />
  );

  if (!e) {
    return (
      <StudioScreen
        title={name}
        back={back}
        busy={q.status === "loading"}
        sheet={
          q.status === "error" ? (
            <ErrorCard title={t("card.missing")} message={q.message} onRetry={q.retry} />
          ) : (
            <Skeleton className="h-96" />
          )
        }
      />
    );
  }

  const tech = techniqueOf(e, locale);
  const phases = shot?.clip && !HOLDS.has(shot.clip) ? PHASES : [];
  // Короткі підказки — просто під фазами; довгі й англійські — списком.
  const captions =
    phases.length > 0 && !tech.english && tech.steps.slice(0, 3).every((s) => s.length <= 48)
      ? tech.steps.slice(0, 3)
      : [];
  const steps = tech.steps.slice(captions.length);
  const step = e.incrementG ?? settings.data?.incrementG ?? null;
  const info: [string, string][] = [
    [t("card.equipment"), e.equipment ? capitalize(t(`eq.${e.equipment}` as MessageKey)) : ""],
    [
      t("card.type"),
      e.mechanic ? t(e.mechanic === "compound" ? "card.compound" : "card.isolation") : "",
    ],
    [t("card.step"), step ? `${w(step)} ${unitLabel}` : ""],
    [t("card.record"), stats.data?.bestE1rmG ? `${e1(stats.data.bestE1rmG)} ${unitLabel}` : ""],
  ];
  return (
    <>
      <StudioScreen
        title={name}
        titleBelow
        sub={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {e.primary.length > 0 && (
              <LegendDot className="bg-load">{muscles(e.primary)}</LegendDot>
            )}
            {e.secondary.length > 0 && (
              <LegendDot className="bg-(--c-heat-2)">{muscles(e.secondary)}</LegendDot>
            )}
          </span>
        }
        back={back}
        center={stage.layers}
        actions={
          <RoundButton icon="more_horiz" label={t("card.menu")} onClick={() => setMenu(true)} />
        }
        stage={
          <>
            {stage.view}
            <div
              className={cn(
                "absolute z-10 flex gap-2",
                wide ? "bottom-8 left-8" : "top-2 right-5 flex-col",
              )}
            >
              {stage.play}
              {stage.reset}
              {wide && stage.layers}
            </div>
          </>
        }
        stageClass="h-[44dvh] min-h-72"
        sheet={
          <div className="flex flex-col gap-7">
            {phases.length > 0 && shot && (
              <ol className="grid grid-cols-3 gap-2.5" aria-label={t("card.phases")}>
                {phases.map((p, i) => (
                  <li key={p} className="min-w-0">
                    <span className="bg-tile block aspect-[4/5] overflow-hidden rounded-tile">
                      <BodyFigure className="size-full" shot={{ ...shot, t: p, zoom: 1 }} />
                    </span>
                    {captions[i] && (
                      <span className="t-body-md mt-2 block">
                        {captions[i].replace(/[.;]$/, "")}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <BigButton onClick={() => setAdding(true)}>{t("card.addToPlan")}</BigButton>
              <BigButton
                outline
                onClick={() => go({ tab: "analytics", view: "exercises", key: e.key })}
              >
                {t("card.history")}
              </BigButton>
            </div>
            {(steps.length > 0 || tech.steps.length === 0) && (
              <Section title={t("card.technique")}>
                {tech.english && steps.length > 0 && (
                  <p className="t-body-md text-on-surface-variant">{t("card.techniqueEn")}</p>
                )}
                {steps.length === 0 ? (
                  <p className="t-body-md text-on-surface-variant">{t("card.noTechnique")}</p>
                ) : (
                  <ol
                    start={captions.length + 1}
                    className="t-body-lg flex list-decimal flex-col gap-2 pl-5"
                    lang={tech.english ? "en" : undefined}
                  >
                    {steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                )}
              </Section>
            )}
            {e.notes && (
              <Section title={t("card.notes")}>
                <p className="t-body-lg whitespace-pre-wrap">{e.notes}</p>
              </Section>
            )}
            <ul className="flex flex-col">
              {info
                .filter(([, v]) => v)
                .map(([label, value]) => (
                  <Line key={label} title={label} value={value} />
                ))}
              {e.aliases.length > 0 && (
                <Line title={t("card.aliases")} sub={e.aliases.join(", ")} />
              )}
            </ul>
            <Section title={t("card.recent")}>
              {stats.status === "error" ? (
                <ErrorCard title={t("state.error")} message={stats.message} onRetry={stats.retry} />
              ) : !stats.data ? (
                <Skeleton className="h-24" />
              ) : stats.data.recent.length === 0 ? (
                <p className="t-body-md text-on-surface-variant">{t("card.noRecent")}</p>
              ) : (
                <ul className="flex flex-col">
                  {stats.data.recent.map((r) => (
                    <Line
                      key={r.workoutId}
                      href={href({ tab: "workout", id: r.workoutId })}
                      title={dayMonth(r.date, locale)}
                      sub={setsLine(r.sets, w)}
                      value={<span className="t-body-md">{r.title}</span>}
                    />
                  ))}
                </ul>
              )}
            </Section>
          </div>
        }
      />
      <ExerciseMenu
        exercise={e}
        open={menu}
        onClose={() => setMenu(false)}
        onEdit={() => setEdit(true)}
      />
      <ExerciseForm
        open={edit}
        onClose={() => setEdit(false)}
        exercise={e}
        onSaved={() => setEdit(false)}
      />
      <AddToPlan exercise={e} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

/** Вибір дня активного плану, куди додати вправу. */
function AddToPlan({
  exercise,
  open,
  onClose,
}: {
  exercise: ExerciseView;
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { name } = useNames();
  const { mutate } = useSport();
  const plan = useCommand<PlanDetail | null>("sport.plan.active", open ? {} : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = (dayId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    mutate("sport.plan.item.add", { dayId, exerciseKey: exercise.key, ...NEW_ITEM })
      .then(() => {
        onClose();
        go({ tab: "plan", dayId });
      })
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("card.addToPlan")}
      description={t("card.addHint")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4">
        {plan.status === "loading" && <Skeleton className="h-32" />}
        {plan.status === "error" && (
          <ErrorCard title={t("state.error")} message={plan.message} onRetry={plan.retry} />
        )}
        {plan.status === "ready" && !plan.data && (
          <>
            <p className="t-body-lg">{t("card.noPlan")}</p>
            <BigButton onClick={() => go({ tab: "plan-new" })}>{t("new.title")}</BigButton>
          </>
        )}
        <ul className="flex flex-col">
          {(plan.data?.days ?? []).map((d) => {
            const has = d.items.some((i) => i.exerciseKey === exercise.key);
            return (
              <Line
                key={d.id}
                onClick={() => add(d.id)}
                title={name(d)}
                sub={[
                  d.weekday ? capitalize(weekdayFull(d.weekday, locale)) : null,
                  has ? t("card.alreadyIn") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                value={
                  <span className="t-body-md">{t("train.exercises", { n: d.items.length })}</span>
                }
              />
            );
          })}
        </ul>
        {error && (
          <p role="alert" className="t-body-md text-danger">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** «⋯» картки: змінити, архівувати свою вправу. */
function ExerciseMenu({
  exercise,
  open,
  onClose,
  onEdit,
}: {
  exercise: ExerciseView | undefined;
  open: boolean;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const { mutate } = useSport();
  const [error, setError] = useState<string | null>(null);
  const archive = async () => {
    if (!exercise) return;
    try {
      await mutate("sport.exercise.archive", {
        key: exercise.key,
        archived: !exercise.archived,
      });
      onClose();
    } catch (e) {
      console.error("sport: archive failed", e);
      setError(errorMessage(e));
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("card.menu")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-2">
        <Button
          variant="secondary"
          icon="edit"
          className="justify-start"
          onClick={() => {
            onClose();
            onEdit();
          }}
        >
          {t("card.edit")}
        </Button>
        {exercise?.source === "custom" && (
          <Button
            variant="secondary"
            icon={exercise.archived ? "unarchive" : "archive"}
            className="justify-start"
            onClick={() => void archive()}
          >
            {exercise.archived ? t("card.unarchive") : t("card.archive")}
          </Button>
        )}
        {error && <p className="t-body-md text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
