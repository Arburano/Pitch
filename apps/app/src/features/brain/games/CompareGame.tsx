import { COMPARE_SECONDS, compareTrial, createRng } from "@study/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stage } from "./Stage";
import { Stat } from "./Stat";
import { TwoButtons } from "./TwoButtons";
import type { GameProps } from "./types";
import { formatSeconds, useNow } from "./useTicker";

const LIMIT_MS = COMPARE_SECONDS * 1000;

/** «Порівняння» (швидкість): чи однакові два рядки. Помилка забирає одну правильну. */
export function CompareGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [trial, setTrial] = useState(() => compareTrial(rng, startLevel));
  const [correct, setCorrect] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const startedAt = useRef(performance.now());
  const finished = useRef(false);
  const left = LIMIT_MS - (useNow(true) - startedAt.current);

  useEffect(() => {
    if (left > 0 || finished.current) return;
    finished.current = true;
    onFinish({
      score: Math.max(0, correct - mistakes),
      level: startLevel,
      mistakes,
      durationMs: LIMIT_MS,
    });
  }, [left, correct, mistakes, onFinish, startLevel]);

  const answer = useCallback(
    (same: boolean) => {
      if (finished.current) return;
      if (same === trial.same) setCorrect((c) => c + 1);
      else setMistakes((m) => m + 1);
      setTrial(compareTrial(rng, startLevel));
    },
    [trial, rng, startLevel],
  );

  return (
    <Stage
      status={
        <div className="flex justify-between gap-4">
          <Stat label={t("training.timeLeft")} value={formatSeconds(left)} />
          <Stat label={t("training.result")} value={correct} />
          <Stat label={t("training.mistakes")} value={mistakes} />
        </div>
      }
      controls={
        <TwoButtons left={t("training.different")} right={t("training.same")} onAnswer={answer} />
      }
    >
      <div className="flex flex-col items-center gap-3 rounded-lg bg-surface py-6 font-mono t-headline-md landscape:py-3">
        <span className="tracking-widest">{trial.top}</span>
        <span className="tracking-widest">{trial.bottom}</span>
      </div>
    </Stage>
  );
}
