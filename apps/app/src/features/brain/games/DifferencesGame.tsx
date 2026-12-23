import { asLevel3, createRng, DIFF_ROUNDS, diffRound } from "@study/core";
import { cn, MetaLabel, useLayoutClass } from "@study/ui";
import { useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { Stat } from "./Stat";
import type { GameProps } from "./types";
import { formatSeconds, useNow } from "./useTicker";

/** Монохромні фігури: відмінності — за формою, не за кольором. */
function Shape({ kind }: { kind: number }) {
  const common = { className: "fill-on-surface stroke-on-surface", strokeWidth: 0 };
  const shapes = [
    <circle key="c" cx="12" cy="12" r="7" {...common} />,
    <rect key="s" x="5.5" y="5.5" width="13" height="13" rx="1.5" {...common} />,
    <path key="t" d="M12 4.5 L19.5 18.5 H4.5 Z" {...common} />,
    <path key="d" d="M12 3.5 L20.5 12 L12 20.5 L3.5 12 Z" {...common} />,
    <path key="p" d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" {...common} />,
    <circle
      key="r"
      cx="12"
      cy="12"
      r="6"
      className="fill-none stroke-on-surface"
      strokeWidth={2.5}
    />,
    <rect key="b" x="4" y="9.5" width="16" height="5" rx="1.5" {...common} />,
    <path
      key="x"
      d="M6 6 L18 18 M18 6 L6 18"
      className="fill-none stroke-on-surface"
      strokeWidth={3}
      strokeLinecap="round"
    />,
  ];
  return (
    <svg viewBox="0 0 24 24" className="size-[70%]" aria-hidden="true">
      {shapes[kind % shapes.length]}
    </svg>
  );
}

/** «Знайди відмінності» (увага): 3 раунди, торкайтеся змінених клітинок праворуч. Результат — секунди. */
export function DifferencesGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const level = asLevel3(startLevel);
  const layout = useLayoutClass();
  const stacked = layout === "compact";
  const rng = useMemo(() => createRng(), []);
  const [round, setRound] = useState(0);
  const [data, setData] = useState(() => diffRound(rng, level));
  const [found, setFound] = useState<number[]>([]);
  const [wrong, setWrong] = useState<number | null>(null);
  const mistakes = useRef(0);
  const startedAt = useRef(performance.now());
  const finished = useRef(false);
  const now = useNow(!finished.current);

  function tap(i: number) {
    if (finished.current || found.includes(i)) return;
    if (!data.diffs.includes(i)) {
      mistakes.current++;
      setWrong(i);
      setTimeout(() => setWrong((w) => (w === i ? null : w)), 300);
      return;
    }
    const next = [...found, i];
    if (next.length < data.diffs.length) {
      setFound(next);
      return;
    }
    if (round + 1 >= DIFF_ROUNDS) {
      finished.current = true;
      setFound(next);
      const durationMs = performance.now() - startedAt.current;
      onFinish({
        score: Math.round(durationMs / 100) / 10,
        level,
        mistakes: mistakes.current,
        durationMs: Math.round(durationMs),
      });
      return;
    }
    setFound(next);
    setTimeout(() => {
      setRound((r) => r + 1);
      setData(diffRound(rng, level));
      setFound([]);
    }, 500);
  }

  const grid = (cells: number[], interactive: boolean) => (
    <div
      className="grid aspect-square w-full gap-1"
      style={{ gridTemplateColumns: `repeat(${data.size}, minmax(0, 1fr))` }}
    >
      {cells.map((symbol, i) => {
        const isFound = found.includes(i);
        const base = cn(
          "flex items-center justify-center rounded-sm border",
          isFound
            ? "border-on-surface bg-surface-high"
            : wrong === i && interactive
              ? "border-error"
              : "border-transparent bg-surface",
        );
        return interactive ? (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
            key={i}
            type="button"
            aria-label={t("training.cell", { n: i + 1 })}
            onClick={() => tap(i)}
            className={cn(base, "transition-state hover:bg-surface-high")}
          >
            <Shape kind={symbol} />
          </button>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
          <div key={i} className={base}>
            <Shape kind={symbol} />
          </div>
        );
      })}
    </div>
  );

  // Компактний портрет: сітки одна над одною; інакше — поруч.
  const landscape = layout === "compact-landscape";
  const side = stacked
    ? "w-full max-w-[min(100%,36dvh)]"
    : landscape
      ? "w-[min(40vw,calc(100dvh-7.5rem))]"
      : "w-full max-w-[min(48%,70dvh)]";

  // Телефон горизонтально: рахунок — колонкою ліворуч, обидві сітки на всю висоту.
  return (
    <div
      className={cn("flex items-center gap-4", landscape ? "flex-row justify-center" : "flex-col")}
    >
      <div
        className={cn(
          "flex gap-4",
          landscape ? "flex-col" : "w-full max-w-3xl items-end justify-between",
        )}
      >
        <Stat label={t("training.round")} value={`${round + 1}/${DIFF_ROUNDS}`} />
        <Stat label={t("training.time")} value={formatSeconds(now - startedAt.current)} />
        <Stat label={t("training.found")} value={`${found.length}/${data.diffs.length}`} />
        <Stat label={t("training.mistakes")} value={mistakes.current} />
      </div>
      <div
        className={cn(
          "flex justify-center gap-4",
          stacked ? "w-full flex-col items-center" : "flex-row",
          !landscape && "w-full",
        )}
      >
        <div className={cn("flex flex-col gap-1", side)}>
          <MetaLabel>{t("training.original")}</MetaLabel>
          {grid(data.left, false)}
        </div>
        <div className={cn("flex flex-col gap-1", side)}>
          <MetaLabel strong>{t("training.tapDifferences")}</MetaLabel>
          {grid(data.right, true)}
        </div>
      </div>
    </div>
  );
}
