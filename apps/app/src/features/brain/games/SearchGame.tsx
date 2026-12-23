import { createRng, SEARCH_ROUNDS, searchRound } from "@study/core";
import { cn } from "@study/ui";
import { useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stat } from "./Stat";
import type { GameProps } from "./types";
import { formatSeconds, useNow } from "./useTicker";

const TURN = ["", "rotate-90", "rotate-180", "-rotate-90"] as const;

/** «Пошук» (увага): серед кутиків знайти одну фігуру «Т». Результат — секунди на 12 полів. */
export function SearchGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [round, setRound] = useState(0);
  const [data, setData] = useState(() => searchRound(rng, startLevel));
  const [wrong, setWrong] = useState<number | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const startedAt = useRef(performance.now());
  const finished = useRef(false);
  const now = useNow(true);

  function tap(i: number) {
    if (finished.current) return;
    if (i !== data.target) {
      setMistakes((m) => m + 1);
      setWrong(i);
      setTimeout(() => setWrong((w) => (w === i ? null : w)), 300);
      return;
    }
    if (round + 1 >= SEARCH_ROUNDS) {
      finished.current = true;
      const durationMs = performance.now() - startedAt.current;
      onFinish({
        score: Math.round(durationMs / 100) / 10,
        level: startLevel,
        mistakes,
        durationMs: Math.round(durationMs),
      });
      return;
    }
    setRound(round + 1);
    setData(searchRound(rng, startLevel));
  }

  return (
    <div className="flex flex-col items-center gap-6 landscape:flex-row landscape:justify-center">
      <div className="flex w-full max-w-[min(100%,60dvh)] justify-between gap-4 landscape:w-auto landscape:flex-col">
        <Stat label={t("training.round")} value={`${round + 1}/${SEARCH_ROUNDS}`} />
        <Stat label={t("training.time")} value={formatSeconds(now - startedAt.current)} />
        <Stat label={t("training.mistakes")} value={mistakes} />
      </div>
      <div
        className="grid aspect-square w-full max-w-[min(100%,60dvh)] gap-1 landscape:w-[calc(100dvh-7.5rem)]"
        style={{ gridTemplateColumns: `repeat(${data.size}, minmax(0, 1fr))` }}
      >
        {data.turns.map((turn, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
            key={i}
            type="button"
            data-target={i === data.target || undefined}
            aria-label={t("training.cell", { n: i + 1 })}
            onClick={() => tap(i)}
            className={cn(
              "flex items-center justify-center rounded-sm transition-state mouse:hover:bg-surface",
              wrong === i && "bg-error/20",
            )}
          >
            <svg viewBox="0 0 24 24" className={cn("size-[62%]", TURN[turn])} aria-hidden="true">
              <path
                d={i === data.target ? "M4 5h16M12 5v15" : "M6 4v15h13"}
                className="fill-none stroke-on-surface"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
