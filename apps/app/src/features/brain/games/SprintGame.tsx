import { asLevel3, createRng, SPRINT_SECONDS, sprintLevel, sprintProblem } from "@study/core";
import { MetaLabel } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Choices } from "./Choices";
import { Stat } from "./Stat";
import type { GameProps } from "./types";
import { formatSeconds, useNow } from "./useTicker";

const LIMIT_MS = SPRINT_SECONDS * 1000;

/** Рахунковий спринт (швидкість мислення): 60 с прикладів. Результат — кількість правильних. */
export function SprintGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const start = asLevel3(startLevel);
  const rng = useMemo(() => createRng(), []);
  const [correct, setCorrect] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [problem, setProblem] = useState(() => sprintProblem(rng, start));
  const [flash, setFlash] = useState<"ok" | "no" | null>(null);
  const startedAt = useRef(performance.now());
  const finished = useRef(false);
  const now = useNow(true);
  const left = LIMIT_MS - (now - startedAt.current);

  useEffect(() => {
    if (left > 0 || finished.current) return;
    finished.current = true;
    onFinish({ score: correct, level: start, mistakes, durationMs: LIMIT_MS });
  }, [left, correct, mistakes, onFinish, start]);

  const pick = useCallback(
    (value: number) => {
      if (finished.current) return;
      const ok = value === problem.answer;
      const nextCorrect = ok ? correct + 1 : correct;
      if (ok) setCorrect(nextCorrect);
      else setMistakes((m) => m + 1);
      setFlash(ok ? "ok" : "no");
      setTimeout(() => setFlash(null), 250);
      setProblem(sprintProblem(rng, sprintLevel(nextCorrect, start)));
    },
    [problem, correct, rng, start],
  );

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
      <div className="flex justify-between gap-4">
        <Stat label={t("training.timeLeft")} value={formatSeconds(left)} />
        <Stat label={t("training.result")} value={correct} />
        <Stat label={t("training.mistakes")} value={mistakes} />
      </div>
      <p className="text-center t-display-lg lining-nums tabular-nums">
        {problem.a} {problem.op} {problem.b} = ?
      </p>
      <Choices options={problem.options} onPick={pick} disabled={left <= 0} />
      <MetaLabel className="min-h-4 text-center" aria-live="polite">
        {flash === "ok" ? t("training.correct") : flash === "no" ? t("training.wrongShort") : ""}
      </MetaLabel>
    </div>
  );
}
