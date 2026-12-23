import { EXERCISES, type ExerciseInfo } from "@study/core";
import { Icon, Skeleton } from "@study/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useI18n } from "../../shared/i18n";
import { formatLevel, formatScore, SKILL_ICONS } from "../../shared/training/format";
import { BigLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { loadStats, type StatsMap } from "./results";

/** Вправа, яку давно не робили (спершу — жодного разу). */
function longestWaiting(stats: StatsMap): ExerciseInfo {
  return [...EXERCISES].sort(
    (a, b) => (stats[a.id].lastAt ?? 0) - (stats[b.id].lastAt ?? 0),
  )[0] as ExerciseInfo;
}

/** «Мозок»: одна вправа, яка чекає найдовше, і всі решта списком. */
export function BrainScreen() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState<StatsMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadStats()
      .then(setStats)
      .catch(() => setFailed(true));
  }, []);

  const next = stats ? longestWaiting(stats) : EXERCISES[0];
  return (
    <HeroScreen art="brain" title={t("nav.brain")}>
      {(!stats && !failed) || !next ? (
        <Skeleton className="h-28 w-full" />
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">{t(`training.exercises.${next.id}.title`)}</h2>
            <p className="t-body-md text-on-surface-variant">
              {t(`training.exercises.${next.id}.short`)}
            </p>
          </div>
          <BigLink to={`/brain/${next.id}`}>{t("training.start")}</BigLink>
        </>
      )}
      <ul className="flex flex-col">
        {EXERCISES.filter((e) => e.id !== next?.id).map((info) => {
          const own = stats?.[info.id];
          return (
            <li key={info.id}>
              <Link
                to="/brain/$exerciseId"
                params={{ exerciseId: info.id }}
                className="flex min-h-14 items-center gap-3 rounded-md py-2 transition-state mouse:hover:text-accent"
              >
                <Icon name={SKILL_ICONS[info.skill]} className="text-accent" />
                <span className="min-w-0 flex-1 t-title-md">
                  {t(`training.exercises.${info.id}.title`)}
                </span>
                <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">
                  {own?.best !== undefined
                    ? formatScore(t, locale, info, own.best)
                    : own?.attempts && info.levelled
                      ? formatLevel(t, info, own.nextLevel)
                      : ""}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </HeroScreen>
  );
}
