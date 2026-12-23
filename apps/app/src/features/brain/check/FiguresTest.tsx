import {
  countScore,
  createRng,
  FIGURE_PLAN,
  FIGURE_SECONDS,
  type Figure,
  figureQuestion,
  sameFigure,
} from "@study/core";
import { cn } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";
import type { TestProps } from "./types";

const PATHS = [
  "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17Z",
  "M4 4h16v16H4Z",
  "M12 3.5 21 20H3Z",
  "M12 2.5 21.5 12 12 21.5 2.5 12Z",
] as const;
/** Ліва половина — для «напівзаповнених». */
const HALVES = [
  "M12 3.5a8.5 8.5 0 0 0 0 17Z",
  "M4 4h8v16H4Z",
  "M12 3.5V20H3Z",
  "M12 2.5v19L2.5 12Z",
] as const;
const SCALES = [0.55, 0.78, 1] as const;

function Glyph({ figure }: { figure: Figure }) {
  const side = 24;
  return (
    <svg viewBox={`0 0 ${side * 3} ${side}`} className="w-full" aria-hidden="true">
      {Array.from({ length: figure.count }, (_, i) => {
        const x = (side * 3) / 2 + (i - (figure.count - 1) / 2) * side;
        return (
          <g
            // biome-ignore lint/suspicious/noArrayIndexKey: однакові фігури в ряд
            key={i}
            transform={`translate(${x} 12) scale(${(SCALES[figure.size] ?? 1) * 0.92}) translate(-12 -12)`}
            className="stroke-on-surface"
            strokeWidth={2 / (SCALES[figure.size] ?? 1)}
            strokeLinejoin="round"
          >
            <path
              d={PATHS[figure.shape]}
              className={figure.fill === 2 ? "fill-on-surface" : "fill-none"}
            />
            {figure.fill === 1 && <path d={HALVES[figure.shape]} className="fill-on-surface" />}
          </g>
        );
      })}
    </svg>
  );
}

/** Матриця фігур: яка з шести має стояти на місці «?». */
export function FiguresTest({ onDone }: TestProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [index, setIndex] = useState(0);
  const question = useMemo(() => figureQuestion(rng, FIGURE_PLAN[index] ?? 1), [rng, index]);
  const correct = useRef(0);

  const pick = useCallback(
    (option: Figure | null) => {
      const answer = question.cells[8];
      if (option && answer && sameFigure(option, answer)) correct.current++;
      if (index + 1 >= FIGURE_PLAN.length) onDone(countScore(correct.current, FIGURE_PLAN.length));
      else setIndex(index + 1);
    },
    [question, index, onDone],
  );
  useEffect(() => {
    const id = setTimeout(() => pick(null), FIGURE_SECONDS * 1000);
    return () => clearTimeout(id);
  }, [pick]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const option = question.options[Number(e.key) - 1];
      if (option && !e.repeat) pick(option);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [question, pick]);

  const cell = "flex items-center justify-center rounded-md bg-surface px-1.5";
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 landscape:max-w-3xl landscape:gap-0">
      <GameStatus index={index} total={FIGURE_PLAN.length} />
      <div className="flex flex-col gap-6 landscape:grid landscape:grid-cols-2">
        <div className="grid grid-cols-3 gap-2">
          {question.cells.map((figure, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
              key={i}
              className={cn(
                cell,
                "h-20 landscape:h-16",
                i === 8 && "border border-dashed border-on-surface t-headline-md",
              )}
            >
              {i === 8 ? "?" : <Glyph figure={figure} />}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {question.options.map((option, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: варіанти — фіксовані позиції
              key={i}
              type="button"
              data-target={
                (question.cells[8] && sameFigure(option, question.cells[8])) || undefined
              }
              aria-label={t("check.option", { n: i + 1 })}
              onClick={() => pick(option)}
              className={cn(
                cell,
                "h-20 bg-surface-high transition-state mouse:hover:bg-surface-highest landscape:h-24",
              )}
            >
              <Glyph figure={option} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
