import { BodyFigure } from "@study/body3d/view";
import type { TodayResult, WorkoutDetail } from "@study/sport-module";
import { Button, cn, EmptyState, Skeleton } from "@study/ui";
import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { LOWER, levelsOf } from "../../shared/clip";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { minutes } from "../../shared/format";
import { useExercises, useNames, useNow } from "../../shared/hooks";
import { dayMuscles } from "../../shared/plan";
import { topPr, usePrText } from "../../shared/prs";
import { Line, RoundButton, SheetScreen, StudioScreen } from "../../shared/studio";
import { BigButton, ErrorCard, Section, useWeight } from "../../shared/ui";
import { REST_KEY } from "./logic";

interface ListResult {
  items: { id: string; dayId: string | null; status: string; volume: number }[];
}

/** Екран 7 — завершення: підсумок, рекорди, RPE сесії, нотатка → `sport.workout.finish`. */
export function FinishScreen() {
  const { t } = useI18n();
  const { mutate, restAlarm } = useSport();
  const today = useCommand<TodayResult>("sport.workout.today", {});
  // Після «Зберегти» тренування вже не активне — тримаємо id, щоб не читати «активне» знову.
  const [id, setId] = useState<string | null>(null);
  const activeId = today.data?.active?.id ?? null;
  useEffect(() => {
    if (activeId) setId(activeId);
  }, [activeId]);
  const q = useCommand<WorkoutDetail>("sport.workout.get", id ? { id } : null);
  const d = q.data;
  const list = useCommand<ListResult>(
    "sport.workout.list",
    d?.workout.planId ? { planId: d.workout.planId, status: "done", limit: 30 } : null,
  );
  const now = useNow(30_000);
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ton, unit } = useWeight();
  const { ex } = useNames();
  const prText = usePrText();
  const exercises = useExercises(d?.exercises.map((e) => e.exerciseKey) ?? []);

  const back = (
    <RoundButton
      icon="arrow_back"
      label={t("finish.continue")}
      onClick={() => go({ tab: "session" })}
    />
  );
  if (q.status === "error" || (today.data && !activeId && !id)) {
    return (
      <SheetScreen
        header={{ title: t("finish.title"), back }}
        primary={
          <EmptyState
            icon="flag"
            title={t("session.none")}
            action={
              <Button variant="secondary" onClick={() => go({ tab: "train" })}>
                {t("nav.train")}
              </Button>
            }
          />
        }
      />
    );
  }
  if (!d) {
    return (
      <SheetScreen
        header={{ title: t("finish.title"), back }}
        immersive
        primary={
          <div className="flex flex-col gap-4" aria-busy>
            <Skeleton className="mx-auto size-20 rounded-full" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        }
      />
    );
  }

  const w = d.workout;
  const durationMs = (w.endedAt ?? now) - (w.startedAt ?? now);
  const prev = list.data?.items.find((x) => x.dayId === w.dayId && x.id !== w.id);
  const sets = d.exercises.flatMap((e) => e.sets);
  const byExercise = new Map<string, (typeof d.prs)[number][]>();
  for (const p of d.prs)
    byExercise.set(p.exerciseKey, [...(byExercise.get(p.exerciseKey) ?? []), p]);
  const prs = [...byExercise.entries()].flatMap(([key, list]) => {
    const pr = topPr(list);
    return pr ? [{ key, pr }] : [];
  });
  const plannedItems = today.data?.active?.id === w.id ? (today.data.day?.items ?? []) : [];
  const untouched = plannedItems.filter(
    (it) => !d.exercises.some((e) => e.sets.some((s) => s.planItemId === it.id)),
  ).length;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await mutate("sport.workout.finish", { rpe, note: note.trim() || null });
      globalThis.localStorage?.removeItem(REST_KEY);
      restAlarm.cancel();
      restAlarm.workout(null);
      globalThis.localStorage?.removeItem(`sport.session.${w.id}`);
      go({ tab: "train" });
    } catch (e) {
      console.error("sport: finish failed", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const worked = d.exercises.map((e) => ({ exerciseKey: e.exerciseKey, sets: e.workSets }));
  const muscles = dayMuscles(worked, exercises);
  const lower = muscles.primary.length > 0 && muscles.primary.every((m) => LOWER.has(m));
  const diffT = prev ? d.volume - prev.volume : 0;

  return (
    <StudioScreen
      title={t("finish.done")}
      sub={[
        w.title,
        t("unit.minutes", { n: minutes(durationMs) }),
        t("finish.sets", { n: d.setCount }),
      ].join(", ")}
      immersive
      back={back}
      stage={
        <BodyFigure
          className="absolute inset-0"
          shot={{
            levels: levelsOf(muscles.primary, muscles.secondary),
            az: -28,
            h: lower ? 1.25 : 1.12,
            at: lower ? [0, 0.6, 0] : [0, 1.2, 0],
            floor: false,
          }}
          label={t("train.figure", {
            list: muscles.primary.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
          })}
        />
      }
      stageClass="h-[36dvh] min-h-60"
      sheet={
        <div className="flex flex-col gap-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="t-sp-big tabular-nums">{ton(d.volume)}</p>
              <p className="t-body-md mt-2 text-on-surface-variant">
                {t(unit === "kg" ? "finish.volume" : "finish.volumeLb")}
                {prev && Math.abs(diffT) > 0
                  ? `, ${t(diffT > 0 ? "finish.volumeMore" : "finish.volumeLess", { v: ton(Math.abs(diffT)) })}`
                  : ""}
              </p>
            </div>
            <div className="text-right">
              <p className={cn("t-sp-big tabular-nums", prs.length > 0 && "text-accent")}>
                {prs.length}
              </p>
              <p className="t-body-md mt-2 text-on-surface-variant">
                {t("finish.prs", { n: prs.length })}
              </p>
            </div>
          </div>
          {prs.length > 0 && (
            <ul className="flex flex-col border-t border-outline-variant">
              {prs.map(({ key, pr }) => (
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
          )}
          {untouched > 0 && (
            <p className="t-body-md text-on-surface-variant">
              {t("finish.untouched", { n: untouched })}
            </p>
          )}
          <Section title={t("finish.rpe")}>
            <div
              className="flex rounded-xl bg-surface-high p-1"
              role="radiogroup"
              aria-label={t("finish.rpe")}
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
                // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={rpe === v}
                  onClick={() => setRpe(rpe === v ? null : v)}
                  className={cn(
                    "h-11 min-w-0 flex-1 rounded-lg tabular-nums transition-state",
                    rpe === v ? "t-label-lg bg-on-surface text-ink" : "t-body-md hover:bg-surface",
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
            <p className="t-body-md flex justify-between text-on-surface-variant">
              <span>{t("finish.rpeLow")}</span>
              <span>{t("finish.rpeHigh")}</span>
            </p>
          </Section>
          <label className="flex flex-col gap-2">
            <span className="t-title-md">{t("finish.note")}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder={t("finish.notePlaceholder")}
              className="t-body-lg w-full rounded-xl border-[1.5px] border-outline-variant bg-transparent p-3 text-on-surface outline-none placeholder:text-on-surface-muted focus:border-on-surface"
            />
          </label>
          {error && (
            <ErrorCard title={t("finish.failed")} message={error} onRetry={() => void save()} />
          )}
          <div className="sticky bottom-0 -mb-2 bg-bg py-2">
            <BigButton block disabled={busy} onClick={() => void save()}>
              {t("finish.save")}
            </BigButton>
          </div>
        </div>
      }
    />
  );
}
