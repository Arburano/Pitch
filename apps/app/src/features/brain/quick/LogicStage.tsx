import { createRng, figureTrial, MINUS_AFTER } from "@study/core";
import { cn, useLayoutClass } from "@study/ui";
import { useMemo, useState } from "react";
import { useT } from "../../../shared/i18n";
import { StageLayout } from "./StageLayout";
import { Figure } from "./shapes";
import type { StageProps } from "./types";

/** Дві фігури й знак: вибрати, що вийде. */
export function LogicStage({ answered, onAnswer }: StageProps) {
  const t = useT();
  const compact = useLayoutClass() === "compact";
  const rng = useMemo(() => createRng(), []);
  // Перший мінус — одразу після підказки про нього, далі порівну.
  const next = (n: number) =>
    figureTrial(rng, n === MINUS_AFTER || (n > MINUS_AFTER && rng() < 0.5) ? "minus" : "plus");
  const [trial, setTrial] = useState(() => next(answered));
  const size = "w-[min(8.5rem,21dvh)]";
  return (
    <StageLayout
      field={
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center",
            compact ? "flex-col gap-4" : "gap-5",
          )}
        >
          <Figure mask={trial.a} className={size} />
          <span
            role="img"
            aria-label={t(`quick.${trial.op}`)}
            data-op={trial.op}
            className={cn(
              "flex size-12 shrink-0 items-center justify-center rounded-full t-display-lg-m",
              trial.op === "minus" ? "bg-on-surface text-bg" : "bg-accent text-on-accent",
            )}
          >
            {trial.op === "plus" ? "+" : "−"}
          </span>
          <Figure mask={trial.b} className={size} />
          <span aria-hidden="true" className="t-display-lg-m">
            =
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "flex aspect-square items-center justify-center rounded-md border-2 border-dashed border-on-surface-variant t-display-lg-m",
              size,
            )}
          >
            ?
          </span>
        </div>
      }
      controls={
        <div className={cn("grid gap-3", compact ? "grid-cols-4" : "grid-cols-2")}>
          {trial.options.map((mask, i) => (
            <button
              key={mask}
              type="button"
              data-right={mask === trial.answer || undefined}
              aria-label={t("quick.option", { n: i + 1 })}
              onClick={() => {
                onAnswer(mask === trial.answer);
                setTrial(next(answered + 1));
              }}
              className="touch-manipulation justify-self-center rounded-md transition-state active:brightness-125"
            >
              <Figure
                mask={mask}
                className={compact ? "w-[min(20vw,5.5rem)]" : "w-[min(6rem,24dvh)]"}
              />
            </button>
          ))}
        </div>
      }
    />
  );
}
