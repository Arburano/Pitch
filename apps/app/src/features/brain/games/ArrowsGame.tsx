import { ARROWS_TRIALS, arrowsDeadline, arrowsTrials, createRng, percent } from "@study/core";
import { cn, Icon } from "@study/ui";
import { useCallback, useMemo } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "./GameStatus";
import { Stage } from "./Stage";
import { TwoButtons } from "./TwoButtons";
import type { GameProps } from "./types";
import { useDeadline } from "./useDeadline";

/** «Стрілки» (увага): куди дивиться середня стрілка, хоч сусідні збивають. */
export function ArrowsGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const trials = useMemo(() => arrowsTrials(createRng()), []);
  const isRight = useCallback((i: number) => trials[i]?.right === true, [trials]);
  const { index, shown, feedback, answer } = useDeadline({
    count: ARROWS_TRIALS,
    deadlineMs: arrowsDeadline(startLevel),
    isRight,
    onDone: (correct, durationMs) =>
      onFinish({
        score: percent(correct, ARROWS_TRIALS),
        level: startLevel,
        mistakes: ARROWS_TRIALS - correct,
        durationMs,
      }),
  });
  const trial = trials[index];
  return (
    <Stage
      status={<GameStatus index={index} total={ARROWS_TRIALS} feedback={feedback} />}
      controls={
        <TwoButtons
          left={
            <>
              <Icon name="arrow_back" size={32} />
              <span className="sr-only">{t("training.left")}</span>
            </>
          }
          right={
            <>
              <Icon name="arrow_forward" size={32} />
              <span className="sr-only">{t("training.right")}</span>
            </>
          }
          onAnswer={answer}
        />
      }
    >
      <div className="flex h-40 items-center justify-center gap-1 landscape:h-24">
        {trial &&
          shown &&
          [0, 1, 2, 3, 4].map((i) => (
            <svg
              key={i}
              viewBox="0 0 24 24"
              aria-hidden="true"
              className={cn(
                "size-14",
                !(i === 2 ? trial.right : trial.right === trial.same) && "-scale-x-100",
                feedback && i !== 2 && "opacity-20",
              )}
            >
              <path
                d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5"
                className="fill-none stroke-on-surface"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ))}
        {!shown && <span className="size-2 rounded-full bg-on-surface-muted" />}
      </div>
    </Stage>
  );
}
