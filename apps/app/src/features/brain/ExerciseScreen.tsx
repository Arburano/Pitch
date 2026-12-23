import { DEFAULT_LEVEL, type ExerciseId, findExercise } from "@study/core";
import { EmptyState, ScreenShell } from "@study/ui";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { useI18n } from "../../shared/i18n";
import { formatLevel, formatScore } from "../../shared/training/format";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { ButtonLink, IconLink } from "../../shared/ui/ButtonLink";
import { CorsiGame } from "./games/CorsiGame";
import { DifferencesGame } from "./games/DifferencesGame";
import { LastnGame } from "./games/LastnGame";
import { MatrixGame } from "./games/MatrixGame";
import { SchulteGame } from "./games/SchulteGame";
import { SeriesGame } from "./games/SeriesGame";
import { SprintGame } from "./games/SprintGame";
import type { GameProps } from "./games/types";
import { type ExerciseStats, type GameResult, loadStats, saveResult } from "./results";

const GAMES: Record<ExerciseId, ComponentType<GameProps>> = {
  schulte: SchulteGame,
  differences: DifferencesGame,
  corsi: CorsiGame,
  lastn: LastnGame,
  series: SeriesGame,
  matrix: MatrixGame,
  sprint: SprintGame,
};

/** Вправи з фіксованою складністю — рівень не показуємо. */
const FIXED_LEVEL: ReadonlySet<ExerciseId> = new Set(["schulte"]);

type Phase =
  | { kind: "intro" }
  | { kind: "play"; run: number }
  | { kind: "result"; result: GameResult; record: boolean; saveFailed: boolean };

/** Екран вправи: правила → гра (режим занурення, без навігації) → результат і рекорд. */
export function ExerciseScreen({ exerciseId }: { exerciseId: string }) {
  const { t, locale } = useI18n();
  const info = findExercise(exerciseId);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [stats, setStats] = useState<ExerciseStats | null>(null);
  const [run, setRun] = useState(0);

  const refreshStats = useCallback(() => {
    if (!info) return;
    loadStats()
      .then((all) => setStats(all[info.id]))
      .catch(() => setStats(null));
  }, [info]);

  useEffect(refreshStats, [refreshStats]);

  const finish = useCallback(
    (result: GameResult) => {
      if (!info) return;
      saveResult(info.id, result)
        .then((record) => setPhase({ kind: "result", result, record, saveFailed: false }))
        .catch(() => setPhase({ kind: "result", result, record: false, saveFailed: true }))
        .finally(refreshStats);
    },
    [info, refreshStats],
  );

  if (!info) {
    return (
      <ScreenShell
        header={{ title: t("training.notFound"), plain: true }}
        primary={
          <EmptyState
            icon="search_off"
            title={t("training.notFound")}
            action={<ButtonLink to="/brain">{t("training.backToList")}</ButtonLink>}
          />
        }
      />
    );
  }

  const Game = GAMES[info.id];
  const level = stats?.nextLevel ?? DEFAULT_LEVEL[info.id];
  const showLevel = !FIXED_LEVEL.has(info.id);
  const start = () => {
    setRun((r) => r + 1);
    setPhase({ kind: "play", run: run + 1 });
  };

  return (
    <ScreenShell
      immersive={phase.kind === "play"}
      primaryMaxWidth="reading"
      header={{
        title: t(`training.exercises.${info.id}.title`),
        plain: true,
        back: <IconLink to="/brain" icon="arrow_back" label={t("training.backToList")} />,
      }}
      primary={
        phase.kind === "play" ? (
          <Game key={phase.run} startLevel={level} onFinish={finish} />
        ) : phase.kind === "intro" ? (
          <div className="flex flex-col gap-6">
            <p className="t-body-lg">{t(`training.exercises.${info.id}.rules`)}</p>
            <dl className="flex flex-wrap gap-x-8 gap-y-3">
              {showLevel && (
                <Fact
                  label={stats?.last ? t("training.adaptive") : t("training.startLevel")}
                  value={formatLevel(t, info, level)}
                />
              )}
              {stats?.best !== undefined && (
                <Fact
                  label={info.levelled ? t("training.bestAtLevel") : t("training.best")}
                  value={formatScore(t, locale, info, stats.best)}
                />
              )}
            </dl>
            <BigButton onClick={start} className="w-full compact:w-full mouse:max-w-xs">
              {t("training.start")}
            </BigButton>
          </div>
        ) : (
          <div className="flex min-h-[60dvh] flex-col justify-center gap-6">
            <div className="flex flex-col gap-2">
              <p className="t-title-lg text-accent">
                {phase.record ? t("training.newRecord") : t("training.result")}
              </p>
              <p className="t-display-lg lining-nums tabular-nums">
                {formatScore(t, locale, info, phase.result.score)}
              </p>
              <p className="t-body-md text-on-surface-variant tabular-nums">
                {t("training.mistakesCount", { count: phase.result.mistakes })}
              </p>
            </div>
            {phase.saveFailed ? (
              <p className="t-body-md text-error" role="alert">
                {t("training.saveFailed")}
              </p>
            ) : (
              showLevel &&
              stats &&
              stats.attempts > 0 && (
                <p className="t-body-md text-on-surface-variant">
                  {t("training.nextStart", { level: formatLevel(t, info, stats.nextLevel) })}
                </p>
              )
            )}
            <div className="grid grid-cols-2 gap-3 mouse:max-w-md">
              <BigLink to="/brain" tone="quiet">
                {t("training.backToList")}
              </BigLink>
              <BigButton onClick={start}>{t("training.again")}</BigButton>
            </div>
          </div>
        )
      }
    />
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="t-label-sm text-on-surface-variant">{label}</dt>
      <dd className="t-title-lg tabular-nums">{value}</dd>
    </div>
  );
}
