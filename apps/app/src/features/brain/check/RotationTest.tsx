import {
  createRng,
  ROTATION_FIGURES,
  ROTATION_SECONDS,
  type RotationTrial,
  rateScore,
  rotationTrial,
} from "@study/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";
import { Stage } from "../games/Stage";
import { TwoButtons } from "../games/TwoButtons";
import { useNow } from "../games/useTicker";
import type { TestProps } from "./types";

const LIMIT_MS = ROTATION_SECONDS * 1000;

function Figure({ trial, side }: { trial: RotationTrial; side: "left" | "right" }) {
  const cells = ROTATION_FIGURES[trial.figure] ?? [];
  const w = Math.max(...cells.map((c) => c[0])) + 1;
  const h = Math.max(...cells.map((c) => c[1])) + 1;
  const mirrored = side === "right" && trial.mirrored;
  return (
    <svg viewBox="-2.6 -2.6 5.2 5.2" className="size-full" aria-hidden="true">
      <g transform={`rotate(${trial[side]}) scale(${mirrored ? -1 : 1} 1)`}>
        {cells.map(([x, y]) => (
          <rect
            key={`${x}:${y}`}
            x={x - w / 2 + 0.04}
            y={y - h / 2 + 0.04}
            width={0.92}
            height={0.92}
            rx={0.12}
            className="fill-on-surface"
          />
        ))}
      </g>
    </svg>
  );
}

/** Поворот подумки: та сама фігура чи її відбиток. 90 секунд. */
export function RotationTest({ onDone }: TestProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [trial, setTrial] = useState(() => rotationTrial(rng));
  const answers = useRef<{ ok: boolean; ms: number }[]>([]);
  const startedAt = useRef(performance.now());
  const shownAt = useRef(performance.now());
  const finished = useRef(false);
  const elapsed = useNow(true, 250) - startedAt.current;

  useEffect(() => {
    if (elapsed < LIMIT_MS || finished.current) return;
    finished.current = true;
    onDone(rateScore(answers.current));
  }, [elapsed, onDone]);

  const answer = useCallback(
    (same: boolean) => {
      if (finished.current) return;
      const now = performance.now();
      answers.current.push({ ok: same === !trial.mirrored, ms: now - shownAt.current });
      shownAt.current = now;
      setTrial(rotationTrial(rng, trial));
    },
    [trial, rng],
  );

  return (
    <Stage
      status={<GameStatus index={Math.min(elapsed, LIMIT_MS)} total={LIMIT_MS} />}
      controls={
        <TwoButtons left={t("check.mirrored")} right={t("check.turned")} onAnswer={answer} />
      }
    >
      <div className="mx-auto grid w-full max-w-md grid-cols-2 gap-3 landscape:max-w-xs">
        <div className="aspect-square rounded-lg bg-surface">
          <Figure trial={trial} side="left" />
        </div>
        <div className="aspect-square rounded-lg bg-surface">
          <Figure trial={trial} side="right" />
        </div>
      </div>
    </Stage>
  );
}
