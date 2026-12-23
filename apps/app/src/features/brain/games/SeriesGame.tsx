import { asLevel3, createRng, SERIES_LENGTH, seriesLevel, seriesQuestion } from "@study/core";
import { MetaLabel } from "@study/ui";
import { useCallback, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Choices } from "./Choices";
import type { GameProps } from "./types";

/** «Продовж ряд» (логіка): 10 рядів, складність росте. Результат — кількість правильних. */
export function SeriesGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const start = asLevel3(startLevel);
  const rng = useMemo(() => createRng(), []);
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState(() => seriesQuestion(rng, seriesLevel(0, start)));
  const [reveal, setReveal] = useState<{ answer: number; picked: number } | null>(null);
  const correct = useRef(0);
  const startedAt = useRef(performance.now());

  const pick = useCallback(
    (value: number) => {
      if (reveal) return;
      const ok = value === question.answer;
      if (ok) correct.current++;
      setReveal({ answer: question.answer, picked: value });
      setTimeout(
        () => {
          const next = index + 1;
          if (next >= SERIES_LENGTH) {
            onFinish({
              score: correct.current,
              level: start,
              mistakes: SERIES_LENGTH - correct.current,
              durationMs: Math.round(performance.now() - startedAt.current),
            });
            return;
          }
          setIndex(next);
          setQuestion(seriesQuestion(rng, seriesLevel(next, start)));
          setReveal(null);
        },
        ok ? 600 : 1400,
      );
    },
    [reveal, question, index, rng, onFinish, start],
  );

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
      <MetaLabel>{t("training.question", { n: index + 1, total: SERIES_LENGTH })}</MetaLabel>
      <p className="text-center t-display-lg lining-nums tabular-nums break-words">
        {question.shown.join(" · ")} · ?
      </p>
      <Choices
        options={question.options}
        onPick={pick}
        disabled={Boolean(reveal)}
        reveal={reveal ?? undefined}
      />
      <p className="min-h-6 text-center t-body-md text-on-surface-variant" aria-live="polite">
        {reveal &&
          (reveal.picked === reveal.answer
            ? t("training.correct")
            : t("training.wrong", { answer: reveal.answer }))}
      </p>
    </div>
  );
}
