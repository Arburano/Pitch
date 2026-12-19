import type { AnalyticsExercise, ExerciseView } from "@study/sport-module";
import { Button, EmptyState, MetaLabel, Sheet, Skeleton } from "@study/ui";
import { useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { BodyMap, levelsOf } from "../../shared/BodyMap";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { dayMonth } from "../../shared/format";
import { ErrorCard, Pill, useSettings, useWeight } from "../../shared/ui";

export type ExerciseDetail = ExerciseView & { instructions: string[] };

export function useExerciseDetail(key: string | null) {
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

/** Робочі підходи тренування рядком: «80 × 8 8 8 7» (однакова вага) або «80×8 · 85×6». */
function setsLine(
  sets: AnalyticsExercise["recent"][number]["sets"],
  w: (g: number | null) => string,
) {
  const work = sets.filter((s) => s.kind === "work" || s.kind === "amrap");
  if (work.length === 0) return "";
  const loads = new Set(work.map((s) => s.loadG));
  if (loads.size === 1)
    return `${w(work[0]?.loadG ?? null)} × ${work.map((s) => s.reps ?? "–").join(" ")}`;
  return work.map((s) => `${w(s.loadG)}×${s.reps ?? "–"}`).join(" · ");
}

/** Картка вправи (екран 22): карта мʼязів, параметри, техніка, останні тренування. */
export function ExerciseCardBody({ q }: { q: ReturnType<typeof useExerciseDetail> }) {
  const { t, locale } = useI18n();
  const { w, e1, unitLabel } = useWeight();
  const settings = useSettings();
  const key = q.data?.key ?? null;
  const stats = useCommand<AnalyticsExercise>(
    "sport.analytics.exercise",
    key ? { key, range: "all" } : null,
  );
  if (q.status === "error") {
    return <ErrorCard title={t("card.missing")} message={q.message} onRetry={q.retry} />;
  }
  const e = q.data;
  if (!e) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-24" />
        <Skeleton className="h-32" />
      </div>
    );
  }
  const levels = levelsOf(e.primary, e.secondary);
  const tech = techniqueOf(e, locale);
  const step = e.incrementG ?? settings.data?.incrementG ?? null;
  const type = [
    e.mechanic ? t(e.mechanic === "compound" ? "card.compound" : "card.isolation") : null,
    e.category && e.category !== "strength" ? e.category : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const info: [string, string, boolean?][] = [
    [t("card.equipment"), e.equipment ? t(`eq.${e.equipment}` as MessageKey) : "—"],
    [t("card.type"), type || "—"],
    [t("card.step"), step ? `${w(step)} ${unitLabel}` : "—"],
    [
      t("card.record"),
      stats.data?.bestE1rmG ? `${e1(stats.data.bestE1rmG)} ${unitLabel}` : "—",
      Boolean(stats.data?.bestE1rmG),
    ],
  ];
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col items-center gap-3 rounded-xl bg-surface p-5">
        <div className="flex justify-center gap-6">
          {(["front", "back"] as const).map((view) => (
            <BodyMap
              key={view}
              view={view}
              levels={levels}
              width={120}
              label={t("mu.mapAria", { view: t(view === "front" ? "mu.front" : "mu.back") })}
            />
          ))}
        </div>
        <div className="bodymap flex gap-4 t-body-md text-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] bg-(--c-heat-4)" />
            {t("card.primary")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] bg-(--c-heat-2)" />
            {t("card.secondary")}
          </span>
        </div>
        <p className="sr-only">
          {t("card.primary")}: {e.primary.map((m) => t(`muscle.${m}` as MessageKey)).join(", ")}.{" "}
          {t("card.secondary")}:{" "}
          {e.secondary.map((m) => t(`muscle.${m}` as MessageKey)).join(", ") || "—"}.
        </p>
      </section>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {info.map(([label, value, accent]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="t-body-md text-on-surface-variant">{label}</dt>
            <dd className={accent ? "t-title-md text-accent" : "t-title-md"}>{value}</dd>
          </div>
        ))}
      </dl>

      <section className="flex flex-col gap-2">
        <MetaLabel>
          {tech.english && tech.steps.length > 0 ? t("card.techniqueEn") : t("card.technique")}
        </MetaLabel>
        {tech.steps.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("card.noTechnique")}</p>
        ) : (
          <ol className="flex list-decimal flex-col gap-2 pl-5 t-body-md text-on-surface">
            {tech.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
      </section>

      {e.notes && (
        <section className="flex flex-col gap-2">
          <MetaLabel>{t("card.notes")}</MetaLabel>
          <p className="t-body-md whitespace-pre-wrap">{e.notes}</p>
        </section>
      )}
      {e.aliases.length > 0 && (
        <section className="flex flex-col gap-2">
          <MetaLabel>{t("card.aliases")}</MetaLabel>
          <div className="flex flex-wrap gap-2">
            {e.aliases.map((a) => (
              <Pill key={a}>{a}</Pill>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <MetaLabel>{t("card.recent")}</MetaLabel>
          <Button
            variant="ghost"
            className="text-accent!"
            onClick={() => go({ tab: "analytics", view: "exercises", key: e.key })}
          >
            {t("card.analytics")}
          </Button>
        </div>
        {stats.status === "error" ? (
          <ErrorCard title={t("state.error")} message={stats.message} onRetry={stats.retry} />
        ) : !stats.data ? (
          <Skeleton className="h-24" />
        ) : stats.data.recent.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("card.noRecent")}</p>
        ) : (
          <ul className="flex flex-col">
            {stats.data.recent.map((r) => (
              <li key={r.workoutId}>
                <a
                  href={`#/workout/${r.workoutId}`}
                  className="flex min-h-12 items-center justify-between gap-3 rounded-md py-2 transition-state hover:bg-surface"
                >
                  <span className="t-title-md truncate">
                    {dayMonth(r.date, locale)} · {r.title}
                  </span>
                  <span className="t-body-md shrink-0 tabular-nums text-on-surface-variant">
                    {setsLine(r.sets, w)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** «⋯» картки: змінити, архівувати свою вправу. */
export function ExerciseMenu({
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

export function NoExercise() {
  const { t } = useI18n();
  return <EmptyState icon="menu_book" title={t("lib.pick")} />;
}
