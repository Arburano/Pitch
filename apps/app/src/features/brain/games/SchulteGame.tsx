import { createRng, schulteDone, schulteGrid, schulteStart, schulteTap } from "@study/core";
import { cn } from "@study/ui";
import { useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stat } from "./Stat";
import type { GameProps } from "./types";
import { formatSeconds, useNow } from "./useTicker";

const SIZE = 5;

/** Таблиця Шульте 5×5 (увага): знайти 1…25 по черзі. Результат — секунди. */
export function SchulteGame({ onFinish }: Pick<GameProps, "onFinish">) {
  const t = useT();
  const grid = useMemo(() => schulteGrid(createRng(), SIZE), []);
  const [state, setState] = useState(() => schulteStart(SIZE));
  const [wrong, setWrong] = useState<number | null>(null);
  const startedAt = useRef(performance.now());
  const done = schulteDone(state);
  const now = useNow(!done);

  function tap(value: number) {
    if (done) return;
    const nextState = schulteTap(state, value);
    setState(nextState);
    if (nextState.mistakes > state.mistakes) {
      setWrong(value);
      setTimeout(() => setWrong((w) => (w === value ? null : w)), 300);
    }
    if (schulteDone(nextState)) {
      const durationMs = performance.now() - startedAt.current;
      onFinish({
        score: Math.round(durationMs / 100) / 10,
        level: 1,
        mistakes: nextState.mistakes,
        durationMs: Math.round(durationMs),
      });
    }
  }

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex w-full max-w-[min(100%,60dvh)] justify-between gap-4">
        <Stat label={t("training.next")} value={done ? "—" : state.next} />
        <Stat label={t("training.time")} value={formatSeconds(now - startedAt.current)} />
        <Stat label={t("training.mistakes")} value={state.mistakes} />
      </div>
      <div
        className="grid aspect-square w-full max-w-[min(100%,60dvh)] gap-2"
        style={{ gridTemplateColumns: `repeat(${SIZE}, minmax(0, 1fr))` }}
      >
        {grid.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => tap(value)}
            className={cn(
              "flex items-center justify-center rounded-md border bg-surface t-headline-md transition-state select-none",
              wrong === value
                ? "border-error text-error"
                : "border-outline-variant hover:bg-surface-high",
            )}
          >
            <span className="lining-nums tabular-nums">{value}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
