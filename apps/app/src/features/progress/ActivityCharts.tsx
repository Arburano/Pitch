import { EXERCISES, type ExerciseId, findExercise } from "@study/core";
import {
  BarChart,
  Card,
  Chip,
  EmptyState,
  LineChart,
  MetaLabel,
  SectionHeader,
  Skeleton,
  StatTile,
} from "@study/ui";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../shared/i18n";
import { formatLevel, formatScore } from "../../shared/training/format";
import { ButtonLink } from "../../shared/ui/ButtonLink";
import { loadProgress, type ProgressData } from "./data";

/** «Звіт за тиждень»: хвилини по днях, серія і динаміка тренувань. */
export function ActivityCharts() {
  const { t, locale } = useI18n();
  const [data, setData] = useState<ProgressData | null>(null);
  const [failed, setFailed] = useState(false);
  const [exercise, setExercise] = useState<ExerciseId | null>(null);

  useEffect(() => {
    loadProgress()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const tried = useMemo(
    () => EXERCISES.filter((e) => (data?.training[e.id]?.length ?? 0) > 0),
    [data],
  );
  const selected = exercise ?? tried[0]?.id ?? null;
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const fullDay = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" });

  if (failed) {
    return <EmptyState icon="error" title={t("progress.loadFailed")} />;
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const weekData = data.week.map((d) => ({
    label: weekday.format(d.day),
    value: d.minutes,
    tooltip: `${fullDay.format(d.day)} · ${t("progress.minutes", { value: num.format(d.minutes) })}`,
  }));
  const info = selected ? findExercise(selected) : undefined;
  const points = selected ? (data.training[selected] ?? []) : [];
  const trendData = info
    ? points.map((p) => ({
        label: shortDate.format(p.at),
        value: p.score,
        tooltip: `${shortDate.format(p.at)} · ${formatScore(t, locale, info, p.score)}${
          p.level !== null && info.id !== "schulte" ? ` · ${formatLevel(t, info, p.level)}` : ""
        }`,
      }))
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        <StatTile
          dense
          label={t("progress.weekTotal")}
          value={t("progress.minutes", { value: num.format(data.weekMinutes) })}
        />
        <StatTile
          dense
          label={t("progress.streak")}
          value={t("progress.days", { count: data.streak })}
        />
      </div>
      <Card className="flex flex-col gap-3">
        <MetaLabel>{t("progress.minutesByDay")}</MetaLabel>
        <BarChart
          data={weekData}
          title={t("progress.minutesByDay")}
          columns={[t("progress.day"), t("progress.minutesCol")]}
          formatValue={(v) => num.format(v)}
          highlight={weekData.length - 1}
        />
      </Card>
      <section className="flex flex-col gap-3">
        <SectionHeader title={t("progress.trainingTrend")} />
        {tried.length === 0 || !info ? (
          <EmptyState
            icon="neurology"
            title={t("progress.noTraining")}
            action={<ButtonLink to="/brain">{t("progress.toTraining")}</ButtonLink>}
          />
        ) : (
          <Card className="flex flex-col gap-3">
            <div className="flex gap-2 overflow-x-auto">
              {tried.map((e) => (
                <Chip
                  key={e.id}
                  label={t(`training.exercises.${e.id}.title`)}
                  selected={e.id === selected}
                  onClick={() => setExercise(e.id)}
                />
              ))}
            </div>
            <MetaLabel>
              {info.better === "lower" ? t("progress.lowerBetter") : t("progress.higherBetter")}
            </MetaLabel>
            <LineChart
              data={trendData}
              title={`${t(`training.exercises.${info.id}.title`)} · ${t("progress.trainingTrend")}`}
              columns={[t("progress.date"), t("training.result")]}
              formatValue={(v) => num.format(v)}
            />
          </Card>
        )}
      </section>
    </div>
  );
}
