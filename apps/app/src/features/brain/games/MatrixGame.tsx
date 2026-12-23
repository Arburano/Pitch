import { asLevel5, createRng, MATRIX_LENGTH, matrixLevel, matrixQuestion } from "@study/core";
import { cn, MetaLabel, useLayoutClass } from "@study/ui";
import { useCallback, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Choices } from "./Choices";
import type { GameProps } from "./types";

/** Числові матриці 3×3 (логіка): знайти число замість «?». Результат — кількість правильних. */
export function MatrixGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const start = asLevel5(startLevel);
  // Телефон горизонтально: матриця й відповіді поруч, щоб усе влізло по висоті.
  const landscape = useLayoutClass() === "compact-landscape";
  const rng = useMemo(() => createRng(), []);
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState(() => matrixQuestion(rng, matrixLevel(0, start)));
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
          if (next >= MATRIX_LENGTH) {
            onFinish({
              score: correct.current,
              level: start,
              mistakes: MATRIX_LENGTH - correct.current,
              durationMs: Math.round(performance.now() - startedAt.current),
            });
            return;
          }
          setIndex(next);
          setQuestion(matrixQuestion(rng, matrixLevel(next, start)));
          setReveal(null);
        },
        ok ? 600 : 1600,
      );
    },
    [reveal, question, index, rng, onFinish, start],
  );

  const cellClass = cn(
    "flex items-center justify-center rounded-md border t-headline-md",
    landscape ? "h-12" : "h-16",
  );

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col",
        landscape ? "max-w-3xl gap-3" : "max-w-md gap-6",
      )}
    >
      <MetaLabel>{t("training.matrixQuestion", { n: index + 1, total: MATRIX_LENGTH })}</MetaLabel>
      <div className={landscape ? "grid grid-cols-2 items-center gap-6" : "flex flex-col gap-6"}>
        <div className="grid grid-cols-3 gap-2">
          {question.cells.map((value, i) => {
            const hidden = i === 8;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
                key={i}
                className={cn(
                  cellClass,
                  hidden ? "border-dashed border-on-surface" : "border-transparent bg-surface",
                )}
              >
                <span className="lining-nums tabular-nums">
                  {hidden ? (reveal ? reveal.answer : "?") : value}
                </span>
              </div>
            );
          })}
        </div>
        <Choices
          options={question.options}
          onPick={pick}
          disabled={Boolean(reveal)}
          reveal={reveal ?? undefined}
        />
      </div>
      <p className="min-h-6 text-center t-body-md text-on-surface-variant" aria-live="polite">
        {reveal &&
          (reveal.picked === reveal.answer
            ? t("training.correct")
            : t("training.wrong", { answer: reveal.answer }))}
      </p>
    </div>
  );
}
