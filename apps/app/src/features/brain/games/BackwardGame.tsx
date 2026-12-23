import { corsiCheck, corsiRound, corsiSequence, corsiStart, createRng } from "@study/core";
import { cn, MetaLabel } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stat } from "./Stat";
import type { GameProps } from "./types";

const ON_MS = 800;
const GAP_MS = 250;
const KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** «Числа навпаки» (пам'ять): цифри з'являються по одній, ввести треба з кінця. */
export function BackwardGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const digits = useCallback((n: number) => corsiSequence(rng, n).map((d) => d + 1), [rng]);
  const [state, setState] = useState(() => corsiStart(startLevel));
  const [sequence, setSequence] = useState(() => digits(startLevel));
  const [phase, setPhase] = useState<"show" | "input" | "feedback">("show");
  const [digit, setDigit] = useState<number | null>(null);
  const [input, setInput] = useState<number[]>([]);
  const [ok, setOk] = useState(false);
  const mistakes = useRef(0);
  const startedAt = useRef(performance.now());

  useEffect(() => {
    if (phase !== "show") return;
    const step = ON_MS + GAP_MS;
    const timers = sequence.flatMap((d, i) => [
      setTimeout(() => setDigit(d), 600 + i * step),
      setTimeout(() => setDigit(null), 600 + i * step + ON_MS),
    ]);
    timers.push(setTimeout(() => setPhase("input"), 600 + sequence.length * step));
    return () => timers.forEach(clearTimeout);
  }, [phase, sequence]);

  const type = useCallback(
    (value: number) => {
      if (phase !== "input") return;
      const next = [...input, value];
      setInput(next);
      const check = corsiCheck([...sequence].reverse(), next);
      if (check === "continue") return;
      const correct = check === "correct";
      if (!correct) mistakes.current++;
      setOk(correct);
      setPhase("feedback");
      const after = corsiRound(state, correct);
      setTimeout(
        () => {
          if (after.over) {
            onFinish({
              score: after.span,
              level: startLevel,
              mistakes: mistakes.current,
              durationMs: Math.round(performance.now() - startedAt.current),
            });
            return;
          }
          setState(after);
          setInput([]);
          setSequence(digits(after.length));
          setPhase("show");
        },
        correct ? 700 : 1500,
      );
    },
    [phase, input, sequence, state, digits, onFinish, startLevel],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const value = Number(e.key);
      if (!e.repeat && KEYS.includes(value)) type(value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [type]);

  const status =
    phase === "show"
      ? t("training.remember")
      : phase === "input"
        ? t("training.typeBackward")
        : t(ok ? "training.correct" : "training.wrongShort");

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 landscape:max-w-3xl landscape:gap-3">
      <div className="flex items-end justify-between gap-4">
        <Stat label={t("training.length")} value={state.length} />
        <MetaLabel strong>{status}</MetaLabel>
        <Stat label={t("training.mistakes")} value={mistakes.current} />
      </div>
      <div className="flex flex-col gap-6 landscape:grid landscape:grid-cols-2 landscape:items-center">
        <div
          className="flex h-28 items-center justify-center gap-2 t-stat lining-nums"
          aria-live="polite"
        >
          {phase === "show" ? (
            digit
          ) : phase === "feedback" && !ok ? (
            // Після помилки — що треба було ввести.
            <span className="t-headline-md tracking-widest text-error">
              {[...sequence].reverse().join(" ")}
            </span>
          ) : (
            sequence.map((_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: місця для цифр — фіксовані позиції
                key={i}
                className={cn(
                  "flex h-12 w-8 items-center justify-center rounded-sm t-headline-md",
                  input[i] === undefined ? "bg-surface" : ok ? "text-accent" : "bg-surface-high",
                )}
              >
                {input[i]}
              </span>
            ))
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {KEYS.map((value) => (
            <button
              key={value}
              type="button"
              disabled={phase !== "input"}
              onClick={() => type(value)}
              className="flex h-16 items-center justify-center rounded-md bg-surface-high t-headline-md lining-nums transition-state mouse:hover:bg-surface-highest disabled:opacity-40 landscape:h-14"
            >
              {value}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
