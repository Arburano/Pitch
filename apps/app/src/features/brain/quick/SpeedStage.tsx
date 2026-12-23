import { createRng, patternTrial } from "@study/core";
import { useMemo, useState } from "react";
import { useT } from "../../../shared/i18n";
import { StageLayout } from "./StageLayout";
import { Dots } from "./shapes";
import type { StageProps } from "./types";

/** На орбіті лише один візерунок такий самий, як у центрі. */
export function SpeedStage({ onAnswer }: StageProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [trial, setTrial] = useState(() => patternTrial(rng));
  return (
    <StageLayout
      field={
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative aspect-square w-[min(92%,26rem)] max-h-full landscape:h-[96%] landscape:w-auto">
            <span className="absolute inset-[14%] rounded-full border-2 border-outline-variant" />
            <span className="absolute inset-[37%]">
              <Dots cells={trial.centre} lit />
            </span>
            {trial.options.map((cells, i) => {
              const a = trial.angle + (i / trial.options.length) * Math.PI * 2;
              return (
                <button
                  key={cells.join()}
                  type="button"
                  data-right={i === trial.answer || undefined}
                  aria-label={t("quick.option", { n: i + 1 })}
                  onPointerDown={() => {
                    onAnswer(i === trial.answer);
                    setTrial(patternTrial(rng));
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    onAnswer(i === trial.answer);
                    setTrial(patternTrial(rng));
                  }}
                  className="absolute size-[26%] -translate-1/2 touch-manipulation rounded-full transition-state active:brightness-125"
                  style={{ left: `${50 + Math.cos(a) * 36}%`, top: `${50 + Math.sin(a) * 36}%` }}
                >
                  <Dots cells={cells} />
                </button>
              );
            })}
          </div>
        </div>
      }
    />
  );
}
