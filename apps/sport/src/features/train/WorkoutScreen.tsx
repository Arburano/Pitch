import type { SetView, WorkoutDetail } from "@study/sport-module";
import {
  Button,
  EmptyState,
  IconButton,
  ScreenShell,
  Sheet,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { minutes, shortDate, timeOf } from "../../shared/format";
import { useExercises, useNames } from "../../shared/hooks";
import { topPr, usePrText } from "../../shared/prs";
import { SetHeader, SetLine } from "../../shared/SetLine";
import {
  ErrorCard,
  PrBanner,
  Section,
  Stepper,
  Tile,
  useSettings,
  useWeight,
} from "../../shared/ui";

const KIND_ORDER = ["e1rm", "load", "reps", "volume"];

/** Екран 2 — минуле тренування: час, обсяг, RPE, рекорди, підходи, нотатка; правка підходів. */
export function WorkoutScreen({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const q = useCommand<WorkoutDetail>("sport.workout.get", { id });
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState<SetView | null>(null);
  const d = q.data;
  const w = d?.workout;
  const back = (
    <IconButton icon="arrow_back" label={t("common.back")} onClick={() => go({ tab: "train" })} />
  );
  const meta = w
    ? [
        shortDate(w.localDate, locale),
        w.startedAt && w.endedAt
          ? `${timeOf(w.startedAt, locale)}–${timeOf(w.endedAt, locale)}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  let body: ReactNode;
  if (q.status === "error") {
    body = <ErrorCard title={t("workout.missing")} message={q.message} onRetry={q.retry} />;
  } else if (!d || !w) {
    body = (
      <div className="flex flex-col gap-4" aria-busy>
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-48" />
      </div>
    );
  } else {
    const summary = <Summary d={d} />;
    const sets = <Exercises d={d} editing={editing} onEdit={setTarget} />;
    body =
      layout === "compact" ? (
        <div className="flex flex-col gap-6">
          {summary}
          {sets}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-6">
          {summary}
          {sets}
        </div>
      );
  }

  return (
    <>
      <ScreenShell
        header={{
          title: w?.title ?? t("workout.title"),
          meta,
          back,
          actions:
            d && d.exercises.length > 0 ? (
              <IconButton
                icon={editing ? "done" : "edit"}
                label={editing ? t("common.done") : t("workout.edit")}
                variant={editing ? "secondary" : "ghost"}
                onClick={() => setEditing((e) => !e)}
              />
            ) : undefined,
        }}
        primary={body}
      />
      <EditSetSheet set={target} onClose={() => setTarget(null)} />
    </>
  );
}

function Summary({ d }: { d: WorkoutDetail }) {
  const { t } = useI18n();
  const { ton, tonLabel } = useWeight();
  const { ex } = useNames();
  const prText = usePrText();
  const exercises = useExercises(d.exercises.map((e) => e.exerciseKey));
  const sets = d.exercises.flatMap((e) => e.sets);
  // Один банер на вправу — найважливіший рекорд.
  const byExercise = new Map<string, (typeof d.prs)[number][]>();
  for (const p of d.prs)
    byExercise.set(p.exerciseKey, [...(byExercise.get(p.exerciseKey) ?? []), p]);
  // Банери — до двох найважливіших (e1RM/вага першими), решта — рядком.
  const tops = [...byExercise.entries()]
    .flatMap(([key, prs]) => {
      const pr = topPr(prs);
      return pr ? [{ key, pr }] : [];
    })
    .sort((a, b) => KIND_ORDER.indexOf(a.pr.kind) - KIND_ORDER.indexOf(b.pr.kind));
  const shown = tops.slice(0, 2);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <Tile
          label={t("workout.time")}
          value={d.durationMs ? minutes(d.durationMs) : "–"}
          unit={d.durationMs ? t("unit.minShort") : undefined}
        />
        <Tile label={t("workout.volume")} value={ton(d.volume)} unit={tonLabel} />
        <Tile label={t("workout.rpe")} value={d.workout.sessionRpe ?? "–"} />
      </div>
      {shown.map(({ key, pr }) => {
        const set = sets.find((s) => s.id === pr.setId) ?? null;
        return (
          <PrBanner key={key}>
            {prText.banner(pr, ex(exercises.get(key), key).toLowerCase(), set)}
          </PrBanner>
        );
      })}
      {tops.length > shown.length && (
        <p className="t-body-md text-on-surface-variant">
          {t("workout.morePrs", { n: tops.length - shown.length })}
        </p>
      )}
      {d.workout.status === "skipped" && (
        <EmptyState
          icon="event_busy"
          title={t("train.skipped")}
          description={d.workout.note ?? undefined}
        />
      )}
      {d.workout.note && d.workout.status !== "skipped" && (
        <Section title={t("workout.note")}>
          <p className="t-body-lg rounded-lg bg-surface p-4">{d.workout.note}</p>
        </Section>
      )}
    </div>
  );
}

function Exercises({
  d,
  editing,
  onEdit,
}: {
  d: WorkoutDetail;
  editing: boolean;
  onEdit: (s: SetView) => void;
}) {
  const { t } = useI18n();
  const { w } = useWeight();
  const { ex } = useNames();
  const exercises = useExercises(d.exercises.map((e) => e.exerciseKey));
  const prSets = new Set(d.prs.map((p) => p.setId).filter(Boolean));
  if (d.exercises.length === 0) return null;
  const labels = {
    n: "#",
    prev: "",
    load: t("set.kg"),
    reps: t("set.reps"),
    rir: "RIR",
  };
  return (
    <div className="flex flex-col gap-6">
      {d.exercises.map((e) => {
        let work = 0;
        return (
          <Section
            key={e.exerciseKey}
            title={ex(exercises.get(e.exerciseKey) ?? e, e.exerciseKey)}
            aside={
              <span className="t-label-sm text-on-surface-variant">
                {t("workout.sets", { n: e.workSets })}
              </span>
            }
          >
            <SetHeader withPrev={false} labels={labels} />
            <div className="flex flex-col gap-2">
              {e.sets.map((s) => {
                const label =
                  s.kind === "warmup"
                    ? t("set.warmupShort")
                    : s.kind === "drop"
                      ? "↓"
                      : String(++work);
                return (
                  <SetLine
                    key={s.id}
                    label={label}
                    load={w(s.loadG)}
                    reps={s.reps === null ? "–" : String(s.reps)}
                    rir={s.rir === null ? "–" : String(s.rir)}
                    done
                    warmup={s.kind === "warmup"}
                    drop={s.kind === "drop"}
                    pr={prSets.has(s.id)}
                    {...(editing
                      ? {
                          onSelect: () => onEdit(s),
                          selectLabel: t("workout.editSet", { n: label }),
                        }
                      : {})}
                  />
                );
              })}
            </div>
          </Section>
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
          <div className="flex gap-3">
            <Stepper
              value={w(cur.loadG)}
              caption={unitLabel}
              decLabel={t("session.weightDown")}
              incLabel={t("session.weightUp")}
              onDec={() => patch({ loadG: Math.max(0, cur.loadG - step) })}
              onInc={() => patch({ loadG: cur.loadG + step })}
            />
            <Stepper
              value={String(cur.reps)}
              caption={t("set.reps")}
              decLabel={t("session.repsDown")}
              incLabel={t("session.repsUp")}
              onDec={() => patch({ reps: Math.max(0, cur.reps - 1) })}
              onInc={() => patch({ reps: cur.reps + 1 })}
            />
          </div>
          <Stepper
            value={cur.rir === null ? "–" : String(cur.rir)}
            caption="RIR"
            decLabel={t("session.rirDown")}
            incLabel={t("session.rirUp")}
            onDec={() => patch({ rir: Math.max(0, (cur.rir ?? 1) - 1) })}
            onInc={() => patch({ rir: Math.min(10, (cur.rir ?? -1) + 1) })}
          />
          {error && <p className="t-body-md text-danger">{error}</p>}
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 border-danger! text-danger!"
              icon="delete"
              onClick={() => void run(() => mutate("sport.set.delete", { id: cur.id }))}
            >
              {t("common.delete")}
            </Button>
            <Button
              className="flex-1 bg-accent! text-on-accent! hover:brightness-110"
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
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
