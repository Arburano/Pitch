import { createRng, REACTION_WARMUP, reactionScore, reactionTrials } from "@study/core";
import { cn, Keycap } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";
import { Stage } from "../games/Stage";
import type { TestProps } from "./types";

/** Реакція з вибором: засвітилося одне з чотирьох кіл — торкнись його. */
export function ReactionTest({ onDone }: TestProps) {
  const t = useT();
  const trials = useMemo(() => reactionTrials(createRng()), []);
  const [index, setIndex] = useState(0);
  const [lit, setLit] = useState(false);
  const litAt = useRef(0);
  const times = useRef<number[]>([]);
  const trial = trials[index];

  useEffect(() => {
    if (!trial) return;
    const id = setTimeout(() => setLit(true), trial.waitMs + (index === 0 ? 600 : 0));
    return () => clearTimeout(id);
  }, [trial, index]);
  // Відлік — від кадру, у якому коло справді з'явилося.
  useEffect(() => {
    if (!lit) return;
    const id = requestAnimationFrame((now) => {
      litAt.current = now;
    });
    return () => cancelAnimationFrame(id);
  }, [lit]);

  const press = useCallback(
    (cell: number, at: number) => {
      if (!lit || !trial || litAt.current === 0) return;
      // Не те коло: спроба не рахується, але й не повторюється.
      if (cell === trial.cell && index >= REACTION_WARMUP) times.current.push(at - litAt.current);
      litAt.current = 0;
      setLit(false);
      if (index + 1 >= trials.length) onDone(reactionScore(times.current));
      else setIndex(index + 1);
    },
    [lit, trial, index, trials, onDone],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cell = Number(e.key) - 1;
      if (!e.repeat && cell >= 0 && cell < 4) press(cell, e.timeStamp);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  return (
    <Stage status={<GameStatus index={index} total={trials.length} />}>
      <div className="grid grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((cell) => (
          <button
            key={cell}
            type="button"
            data-lit={(lit && trial?.cell === cell) || undefined}
            aria-label={t("training.cell", { n: cell + 1 })}
            onPointerDown={(e) => press(cell, e.timeStamp)}
            className={cn(
              "relative flex aspect-square touch-manipulation items-center justify-center rounded-full select-none",
              lit && trial?.cell === cell ? "bg-accent" : "bg-surface-high",
            )}
          >
            <Keycap className="absolute -bottom-8">{cell + 1}</Keycap>
          </button>
        ))}
      </div>
    </Stage>
  );
}
