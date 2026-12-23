import {
  CHANGE_BLANK_MS,
  CHANGE_CELLS,
  CHANGE_SHOW_MS,
  type ChangeAnswer,
  changeScore,
  changeTrials,
  createRng,
} from "@study/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";
import { Shape } from "../games/Shape";
import { TwoButtons } from "../games/TwoButtons";
import type { TestProps } from "./types";

/** Зорова пам'ять: фігури на мить з'явилися; чи та сама фігура стояла тут? */
export function ChangeTest({ onDone }: TestProps) {
  const t = useT();
  const trials = useMemo(() => changeTrials(createRng()), []);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"wait" | "show" | "blank" | "probe">("wait");
  const answers = useRef<ChangeAnswer[]>([]);
  const trial = trials[index];

  useEffect(() => {
    if (phase === "probe") return;
    const [ms, next] =
      phase === "wait"
        ? ([600, "show"] as const)
        : phase === "show"
          ? ([CHANGE_SHOW_MS, "blank"] as const)
          : ([CHANGE_BLANK_MS, "probe"] as const);
    const id = setTimeout(() => setPhase(next), ms);
    return () => clearTimeout(id);
  }, [phase]);

  const answer = useCallback(
    (same: boolean) => {
      if (phase !== "probe" || !trial) return;
      answers.current.push({ size: trial.size, changed: trial.changed, saidChanged: !same });
      if (index + 1 >= trials.length) onDone(changeScore(answers.current));
      else {
        setIndex(index + 1);
        setPhase("wait");
      }
    },
    [phase, trial, index, trials, onDone],
  );

  const at = (cell: number) =>
    phase === "show"
      ? trial?.items.find((i) => i.cell === cell)?.shape
      : phase === "probe" && trial?.probe.cell === cell
        ? trial.probe.shape
        : undefined;
  return (
    <div className="mx-auto flex w-full max-w-[min(100%,52dvh)] flex-col gap-4 landscape:max-w-3xl landscape:flex-row landscape:items-center landscape:gap-6">
      <div
        data-changed={phase === "probe" ? String(trial?.changed) : undefined}
        className="grid aspect-square w-full grid-cols-4 rounded-lg bg-surface p-2 landscape:w-[calc(100dvh-7rem)] landscape:shrink-0"
      >
        {Array.from({ length: CHANGE_CELLS }, (_, cell) => {
          const shape = at(cell);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
            <span key={cell} className="flex items-center justify-center">
              {shape !== undefined && <Shape kind={shape} />}
            </span>
          );
        })}
      </div>
      <div className="flex flex-1 flex-col gap-4">
        <GameStatus index={index} total={trials.length} />
        <TwoButtons
          left={t("check.changeOther")}
          right={t("check.changeSame")}
          disabled={phase !== "probe"}
          onAnswer={answer}
        />
      </div>
    </div>
  );
}
