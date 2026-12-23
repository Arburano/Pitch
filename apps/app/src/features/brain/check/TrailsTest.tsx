import {
  createRng,
  TRAILS_ITEMS,
  TRAILS_ROUNDS,
  trailLabel,
  trailPoints,
  trailsScore,
} from "@study/core";
import { cn, useLayoutClass } from "@study/ui";
import { useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";
import type { TestProps } from "./types";

/** Ланцюжок: 1 → А → 2 → Б… Числа й літери по черзі, якомога швидше. */
export function TrailsTest({ onDone }: TestProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const wide = useLayoutClass() !== "compact";
  // Сітку вибираємо раз: поворот телефона посеред тесту не має переставляти точки.
  const [cols, rows] = useState(() => (wide ? [6, 3] : [4, 5]) as [number, number])[0];
  const [round, setRound] = useState(0);
  const [points, setPoints] = useState(() => trailPoints(rng, cols, rows));
  const [next, setNext] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const steps = useRef<number[]>([]);
  const last = useRef(performance.now());
  const letters = t("check.letters");

  function tap(order: number, at: number) {
    if (order < next) return;
    if (order !== next) {
      setWrong(order);
      setTimeout(() => setWrong((w) => (w === order ? null : w)), 300);
      return;
    }
    steps.current.push(at - last.current);
    last.current = at;
    if (next + 1 < TRAILS_ITEMS) {
      setNext(next + 1);
      return;
    }
    if (round + 1 >= TRAILS_ROUNDS) {
      onDone(trailsScore(steps.current, TRAILS_ROUNDS));
      return;
    }
    setRound(round + 1);
    setPoints(trailPoints(rng, cols, rows));
    setNext(0);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 landscape:gap-0">
      <GameStatus index={round * TRAILS_ITEMS + next} total={TRAILS_ROUNDS * TRAILS_ITEMS} />
      <div className="relative h-[62dvh] w-full rounded-lg bg-surface landscape:h-[calc(100dvh-8.25rem)]">
        <svg
          className="absolute inset-0 size-full"
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline
            points={points
              .filter((p) => p.order < next)
              .map((p) => `${p.x},${p.y}`)
              .join(" ")}
            className="fill-none stroke-surface-highest"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {points.map((p) => (
          <button
            key={p.order}
            type="button"
            onPointerDown={(e) => tap(p.order, e.timeStamp)}
            className={cn(
              "absolute flex size-12 -translate-1/2 touch-manipulation items-center justify-center rounded-full t-title-lg lining-nums select-none",
              p.order < next
                ? "bg-accent text-on-accent"
                : wrong === p.order
                  ? "bg-error text-on-error"
                  : "bg-surface-highest",
            )}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          >
            {trailLabel(p.order, letters)}
          </button>
        ))}
      </div>
    </div>
  );
}
