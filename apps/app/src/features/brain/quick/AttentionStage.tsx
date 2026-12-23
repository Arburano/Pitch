import { createRng, DIRECTIONS, type Direction, hexTrial } from "@study/core";
import { useLayoutClass } from "@study/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { StageLayout } from "./StageLayout";
import { Arrow, Hex } from "./shapes";
import type { StageProps } from "./types";

const KEYS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowUp: "up",
  ArrowRight: "right",
};
const SWIPE_PX = 30;

/** Стрілка в одному жовтому шестикутнику: провести в той бік або натиснути кнопку. */
export function AttentionStage({ answered, onAnswer }: StageProps) {
  const t = useT();
  const compact = useLayoutClass() === "compact";
  const [cols, rows] = compact ? [3, 5] : [6, 3];
  const rng = useMemo(() => createRng(), []);
  const jitter = useMemo(
    () =>
      Array.from({ length: cols * rows }, () => ({
        x: (rng() - 0.5) * 26,
        y: (rng() - 0.5) * 22,
      })),
    [rng, cols, rows],
  );
  const [trial, setTrial] = useState(() => hexTrial(rng, cols * rows, answered));
  const from = useRef<{ x: number; y: number } | null>(null);

  function answer(d: Direction) {
    onAnswer(d === trial.answer);
    setTrial(hexTrial(rng, cols * rows, answered + 1, trial.target));
  }
  const act = useRef(answer);
  act.current = answer;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = KEYS[e.key];
      if (!d || e.repeat) return;
      e.preventDefault();
      act.current(d);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <StageLayout
      field={
        <div
          className="absolute inset-0 grid touch-none place-items-center px-3 py-2 select-none"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          }}
          onPointerDown={(e) => {
            from.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            const start = from.current;
            from.current = null;
            if (!start) return;
            const dx = e.clientX - start.x;
            const dy = start.y - e.clientY;
            // Палець іде вгору, вгору-ліворуч або вгору-праворуч.
            if (dy < SWIPE_PX / 2 || Math.hypot(dx, dy) < SWIPE_PX) return;
            const angle = (Math.atan2(dx, dy) * 180) / Math.PI;
            answer(angle < -22.5 ? "left" : angle > 22.5 ? "right" : "up");
          }}
        >
          {jitter.map((j, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: клітинки поля сталі
              key={i}
              data-lit={i === trial.target ? trial.answer : undefined}
              className="block h-[min(24dvh,5rem)] expanded:h-26 aspect-square"
              style={{ transform: `translate(${j.x}%, ${j.y}%)` }}
            >
              <Hex
                lit={i === trial.target}
                arrow={i === trial.target ? trial.answer : trial.lures[i]}
              />
            </span>
          ))}
        </div>
      }
      controls={
        <div className="grid grid-cols-3 gap-3">
          {DIRECTIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-label={t(`quick.directions.${d}`)}
              onPointerDown={() => answer(d)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                answer(d);
              }}
              className="flex min-h-16 touch-manipulation items-center justify-center rounded-btn bg-surface-high transition-state active:bg-surface-highest"
            >
              <Arrow to={d} className="size-8" />
            </button>
          ))}
        </div>
      }
    />
  );
}
