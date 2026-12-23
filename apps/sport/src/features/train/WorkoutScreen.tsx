import type { SetView, WorkoutDetail } from "@study/sport-module";
import { cn, EmptyState, Sheet, Skeleton } from "@study/ui";
import { useMemo, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { levelsOf } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { ExerciseThumb, FigurePair } from "../../shared/Figure";
import { minutes, num, shortDate, timeOf } from "../../shared/format";
import { useExercises, useNames } from "../../shared/hooks";
import { dayMuscles } from "../../shared/plan";
import { topPr, usePrText } from "../../shared/prs";
import { Line, RoundButton, SheetScreen, StudioScreen, useTop } from "../../shared/studio";
import { BigButton, ErrorCard, Section, Stepper, useSettings, useWeight } from "../../shared/ui";

const KIND_ORDER = ["e1rm", "load", "reps", "volume"];

/** Минуле тренування: м'язи, обсяг, рекорди, підходи й нотатка; правка підходів. */
export function WorkoutScreen({ id }: { id: string }) {
  useTop();
  const { t, locale } = useI18n();
  const q = useCommand<WorkoutDetail>("sport.workout.get", { id });
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState<SetView | null>(null);
  const d = q.data;
  const w = d?.workout;
  const exercises = useExercises(d?.exercises.map((e) => e.exerciseKey) ?? []);
  const fig = useMemo(() => {
    const worked = (d?.exercises ?? []).map((e) => ({
      exerciseKey: e.exerciseKey,
      sets: e.workSets,
    }));
    const m = dayMuscles(worked, exercises);
    return { ...m, levels: levelsOf(m.primary, m.secondary) };
  }, [d, exercises]);
  const back = (
    <RoundButton icon="arrow_back" label={t("common.back")} onClick={() => go({ tab: "train" })} />
  );

  if (!d || !w) {
    return (
      <StudioScreen
        title={t("workout.title")}
        back={back}
        busy={q.status === "loading"}
        sheet={
          q.status === "error" ? (
            <ErrorCard title={t("workout.missing")} message={q.message} onRetry={q.retry} />
          ) : (
            <Skeleton className="h-96" />
          )
        }
      />
    );
  }
  if (w.status === "skipped") {
    return (
      <SheetScreen
        header={{ title: w.title, meta: shortDate(w.localDate, locale), back }}
        primary={
          <EmptyState
            icon="event_busy"
            title={t("train.skipped")}
            description={w.note ?? undefined}
          />
        }
      />
    );
  }
  return (
    <>
      <StudioScreen
        title={w.title}
        sub={[
          shortDate(w.localDate, locale),
          w.startedAt && w.endedAt
            ? `${timeOf(w.startedAt, locale)}–${timeOf(w.endedAt, locale)}`
            : null,
        ]
          .filter(Boolean)
          .join(", ")}
        back={back}
        actions={
          d.exercises.length > 0 && (
            <RoundButton
              icon={editing ? "done" : "edit"}
              label={editing ? t("common.done") : t("workout.edit")}
              solid={editing}
              onClick={() => setEditing((e) => !e)}
            />
          )
        }
        stage={
          <FigurePair
            levels={fig.levels}
            callouts={fig.ranked
              .slice(0, 6)
              .map((m) => ({ muscle: m, value: num(fig.sets.get(m) ?? 0, locale, 1) }))}
            label={t("train.figure", {
              list: fig.primary.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
            })}
          />
        }
        stageClass="h-[42dvh]"
        sheet={<Details d={d} editing={editing} onEdit={setTarget} />}
      />
      <EditSetSheet set={target} onClose={() => setTarget(null)} />
    </>
  );
}

function Details({
  d,
  editing,
  onEdit,
}: {
  d: WorkoutDetail;
  editing: boolean;
  onEdit: (s: SetView) => void;
}) {
  const { t } = useI18n();
  const { w, ton, tonLabel } = useWeight();
  const { ex } = useNames();
  const prText = usePrText();
  const exercises = useExercises(d.exercises.map((e) => e.exerciseKey));
  const sets = d.exercises.flatMap((e) => e.sets);
  const prSets = new Set(d.prs.map((p) => p.setId).filter(Boolean));
  // Один рядок на вправу — найважливіший рекорд; e1RM і вага першими.
  const byExercise = new Map<string, (typeof d.prs)[number][]>();
  for (const p of d.prs)
    byExercise.set(p.exerciseKey, [...(byExercise.get(p.exerciseKey) ?? []), p]);
  const tops = [...byExercise.entries()]
    .flatMap(([key, prs]) => {
      const pr = topPr(prs);
      return pr ? [{ key, pr }] : [];
    })
    .sort((a, b) => KIND_ORDER.indexOf(a.pr.kind) - KIND_ORDER.indexOf(b.pr.kind));
  const facts = [
    { label: t("workout.volume"), value: `${ton(d.volume)} ${tonLabel}` },
    ...(d.durationMs
      ? [{ label: t("workout.time"), value: `${minutes(d.durationMs)} ${t("unit.minShort")}` }]
      : []),
    ...(d.workout.sessionRpe !== null
      ? [{ label: t("workout.rpe"), value: t("workout.ofTen", { n: d.workout.sessionRpe }) }]
      : []),
  ];
  return (
    <div className="flex flex-col gap-7">
      <dl className="flex justify-between gap-4">
        {facts.map((f) => (
          <div key={f.label} className="flex flex-col-reverse">
            <dt className="t-body-md text-on-surface-variant">{f.label}</dt>
            <dd className="t-headline-lg tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>
      {d.workout.note && (
        <Section title={t("workout.note")}>
          <p className="t-body-lg whitespace-pre-wrap">{d.workout.note}</p>
        </Section>
      )}
      {tops.length > 0 && (
        <Section title={t("rec.title")}>
          <ul className="flex flex-col">
            {tops.map(({ key, pr }) => (
              <Line
                key={key}
                title={ex(exercises.get(key), key)}
                sub={prText.detail(
                  pr,
                  sets.find((s) => s.id === pr.setId),
                )}
                value={
                  <>
                    {prText.value(pr)}{" "}
                    <span className="t-body-md text-on-surface-variant">{prText.diff(pr)}</span>
                  </>
                }
              />
            ))}
          </ul>
        </Section>
      )}
      {editing && (
        <p className="t-body-md text-on-surface-variant" role="status">
          {t("workout.editHint")}
        </p>
      )}
      {d.exercises.map((e) => {
        let work = 0;
        const info = exercises.get(e.exerciseKey);
        return (
          <section key={e.exerciseKey} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              {info && <ExerciseThumb exercise={info} className="size-14" />}
              <h2 className="t-title-md min-w-0">{ex(info ?? e, e.exerciseKey)}</h2>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
              {e.sets.map((s) => {
                const isWork = s.kind !== "warmup" && s.kind !== "drop";
                const label =
                  s.kind === "warmup"
                    ? t("set.warmup")
                    : s.kind === "drop"
                      ? t("set.drop")
                      : t("set.n", { n: ++work });
                const pr = prSets.has(s.id);
                const cls = cn(
                  "flex min-h-14 min-w-0 flex-col items-center justify-center rounded-[14px] px-1 py-2",
                  pr
                    ? "bg-load text-ink"
                    : isWork
                      ? "bg-surface-high"
                      : "bg-surface text-on-surface-variant",
                );
                const body = (
                  <>
                    <span className="t-sp-num whitespace-nowrap tabular-nums">
                      {s.loadG === null ? "" : `${w(s.loadG)} × `}
                      {s.reps ?? "–"}
                    </span>
                    <span className="t-label-sm whitespace-nowrap">
                      {pr
                        ? t("train.pr")
                        : isWork && s.rir !== null
                          ? t("set.reserve", { n: s.rir })
                          : label.toLowerCase()}
                    </span>
                  </>
                );
                return editing ? (
                  <button
                    key={s.id}
                    type="button"
                    className={cn(cls, "outline-[1.5px] -outline-offset-1 outline-outline")}
                    aria-label={t("workout.editSet", { n: label.toLowerCase() })}
                    onClick={() => onEdit(s)}
                  >
                    {body}
                  </button>
                ) : (
                  <div key={s.id} className={cls}>
                    {body}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function EditSetSheet({ set, onClose }: { set: SetView | null; onClose: () => void }) {
  const { t } = useI18n();
  const { mutate } = useSport();
  const settings = useSettings();
  const { w, unitLabel } = useWeight();
  const [draft, setDraft] = useState<{
    id: string;
    loadG: number;
    reps: number;
    rir: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cur =
    set && draft?.id === set.id
      ? draft
      : set
        ? { id: set.id, loadG: set.loadG ?? 0, reps: set.reps ?? 0, rir: set.rir }
        : null;
  const step = settings.data?.incrementG ?? 2_500;
  const patch = (p: Partial<NonNullable<typeof cur>>) => cur && setDraft({ ...cur, ...p });
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      setDraft(null);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Sheet
      open={set !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t("workout.editSetTitle")}
      closeLabel={t("common.close")}
    >
      {cur && (
        <div className="flex flex-col gap-4">
          <div className="flex gap-4">
            <Stepper
              wide
              value={w(cur.loadG)}
              caption={unitLabel}
              decLabel={t("session.weightDown")}
              incLabel={t("session.weightUp")}
              onDec={() => patch({ loadG: Math.max(0, cur.loadG - step) })}
              onInc={() => patch({ loadG: cur.loadG + step })}
            />
            <Stepper
              value={String(cur.reps)}
              caption={t("set.repsCaption")}
              decLabel={t("session.repsDown")}
              incLabel={t("session.repsUp")}
              onDec={() => patch({ reps: Math.max(0, cur.reps - 1) })}
              onInc={() => patch({ reps: cur.reps + 1 })}
            />
          </div>
          <Stepper
            value={cur.rir === null ? "–" : String(cur.rir)}
            caption={t("session.reserve")}
            decLabel={t("session.rirDown")}
            incLabel={t("session.rirUp")}
            onDec={() => patch({ rir: Math.max(0, (cur.rir ?? 1) - 1) })}
            onInc={() => patch({ rir: Math.min(10, (cur.rir ?? -1) + 1) })}
          />
          {error && <p className="t-body-md text-danger">{error}</p>}
          <div className="flex gap-3">
            <BigButton
              outline
              className="flex-1 border-danger! text-danger!"
              icon="delete"
              onClick={() => void run(() => mutate("sport.set.delete", { id: cur.id }))}
            >
              {t("common.delete")}
            </BigButton>
            <BigButton
              className="flex-1"
              icon="check"
              onClick={() =>
                void run(() =>
                  mutate("sport.set.update", {
                    id: cur.id,
                    loadG: cur.loadG,
                    reps: cur.reps,
                    rir: cur.rir,
                  }),
                )
              }
            >
              {t("common.save")}
            </BigButton>
          </div>
        </div>
      )}
    </Sheet>
  );
}
