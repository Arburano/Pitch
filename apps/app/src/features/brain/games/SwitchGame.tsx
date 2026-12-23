import { createRng, percent, SWITCH_TRIALS, switchDeadline, switchTrials } from "@study/core";
import { cn } from "@study/ui";
import { useCallback, useMemo } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "./GameStatus";
import { Stage } from "./Stage";
import { TwoButtons } from "./TwoButtons";
import type { GameProps } from "./types";
import { useDeadline } from "./useDeadline";

/** «Зміна правил» (гнучкість): парне чи непарне, більше чи менше п'яти; правило стрибає. */
export function SwitchGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const trials = useMemo(() => switchTrials(createRng()), []);
  const isRight = useCallback((i: number) => trials[i]?.right === true, [trials]);
  const { index, shown, feedback, answer } = useDeadline({
    count: SWITCH_TRIALS,
    deadlineMs: switchDeadline(startLevel),
    isRight,
    onDone: (correct, durationMs) =>
      onFinish({
        score: percent(correct, SWITCH_TRIALS),
        level: startLevel,
        mistakes: SWITCH_TRIALS - correct,
        durationMs,
      }),
  });
  const trial = trials[index];
  const size = trial?.rule === "size";
  return (
    <Stage
      status={<GameStatus index={index} total={SWITCH_TRIALS} feedback={feedback} />}
      controls={
        <TwoButtons
          left={<Pair a={t("training.odd")} b={t("training.less")} />}
          right={<Pair a={t("training.even")} b={t("training.more")} />}
          onAnswer={answer}
        />
      }
    >
      <div className="flex h-48 items-center justify-center landscape:h-28">
        {trial && shown && (
          <div
            className={cn(
              "flex h-full min-w-48 flex-col items-center justify-center gap-1 rounded-lg px-6",
              size ? "bg-accent text-on-accent" : "bg-surface-highest",
            )}
          >
            <span className="t-title-md">
              {t(size ? "training.ruleSize" : "training.ruleParity")}
            </span>
            <span className="t-stat lining-nums">{trial.digit}</span>
          </div>
        )}
        {!shown && <span className="size-2 rounded-full bg-on-surface-muted" />}
      </div>
    </Stage>
  );
}

/** Обидва значення кнопки сталі: згадати, яке з них діє зараз, — і є вправа. */
function Pair({ a, b }: { a: string; b: string }) {
  return (
    <span className="flex flex-col gap-0.5 t-title-md">
      <span>{a}</span>
      <span>{b}</span>
    </span>
  );
}
