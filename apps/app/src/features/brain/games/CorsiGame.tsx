import {
  CORSI_CELLS,
  corsiCheck,
  corsiRound,
  corsiSequence,
  corsiStart,
  createRng,
} from "@study/core";
import { cn, MetaLabel } from "@study/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stat } from "./Stat";
import type { GameProps } from "./types";

const ON_MS = 650;
const GAP_MS = 250;

type Phase = "show" | "input" | "feedback";

/** Блоки Корсі 3×3 (зорово-просторова пам'ять). Результат — найдовша повторена послідовність. */
export function CorsiGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [state, setState] = useState(() => corsiStart(startLevel));
  const [sequence, setSequence] = useState(() => corsiSequence(rng, startLevel));
  const [phase, setPhase] = useState<Phase>("show");
  const [lit, setLit] = useState<number | null>(null);
  const [input, setInput] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | null>(null);
  const mistakes = useRef(0);
  const startedAt = useRef(performance.now());

  // Показ послідовності: клітинки світяться по черзі.
  useEffect(() => {
    if (phase !== "show") return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    sequence.forEach((cell, i) => {
      const at = 600 + i * (ON_MS + GAP_MS);
      timers.push(setTimeout(() => setLit(cell), at));
      timers.push(setTimeout(() => setLit(null), at + ON_MS));
    });
    timers.push(
      setTimeout(
        () => {
          setInput([]);
          setPhase("input");
        },
        600 + sequence.length * (ON_MS + GAP_MS),
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [phase, sequence]);

  function endRound(correct: boolean) {
    if (!correct) mistakes.current++;
    const next = corsiRound(state, correct);
    setFeedback(correct ? "correct" : "wrong");
    setPhase("feedback");
    setTimeout(() => {
      setFeedback(null);
      if (next.over) {
        const durationMs = Math.round(performance.now() - startedAt.current);
        onFinish({ score: next.span, level: startLevel, mistakes: mistakes.current, durationMs });
        return;
      }
      setState(next);
      setSequence(corsiSequence(rng, next.length));
      setPhase("show");
    }, 800);
  }

  function tap(cell: number) {
    if (phase !== "input") return;
    const nextInput = [...input, cell];
    setInput(nextInput);
    setLit(cell);
    setTimeout(() => setLit((c) => (c === cell ? null : c)), 200);
    const check = corsiCheck(sequence, nextInput);
    if (check !== "continue") endRound(check === "correct");
  }

  const status =
    phase === "show"
      ? t("training.watch")
      : phase === "input"
        ? t("training.repeat")
        : feedback === "correct"
          ? t("training.correct")
          : t("training.wrongShort");

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex w-full max-w-[min(100%,55dvh)] items-end justify-between gap-4">
        <Stat label={t("training.length")} value={state.length} />
        <MetaLabel strong>{status}</MetaLabel>
        <Stat label={t("training.mistakes")} value={mistakes.current} />
      </div>
      <div
        className="grid aspect-square w-full max-w-[min(100%,55dvh)] grid-cols-3 gap-3"
        aria-live="polite"
      >
        {Array.from({ length: CORSI_CELLS }, (_, cell) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
            key={cell}
            type="button"
            aria-label={t("training.cell", { n: cell + 1 })}
            disabled={phase !== "input"}
            onClick={() => tap(cell)}
            className={cn(
              "rounded-lg border transition-state",
              lit === cell
                ? "border-accent bg-accent"
                : feedback === "wrong"
                  ? "border-error bg-surface"
                  : "border-transparent bg-surface",
              phase === "input" && "hover:bg-surface-high",
            )}
          />
        ))}
      </div>
    </div>
  );
}
