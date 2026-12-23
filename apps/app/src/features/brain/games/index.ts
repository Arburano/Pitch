import type { ExerciseId } from "@study/core";
import type { ComponentType } from "react";
import { ArrowsGame } from "./ArrowsGame";
import { BackwardGame } from "./BackwardGame";
import { CompareGame } from "./CompareGame";
import { CorsiGame } from "./CorsiGame";
import { DifferencesGame } from "./DifferencesGame";
import { LastnGame } from "./LastnGame";
import { MatrixGame } from "./MatrixGame";
import { SchulteGame } from "./SchulteGame";
import { SearchGame } from "./SearchGame";
import { SeriesGame } from "./SeriesGame";
import { SprintGame } from "./SprintGame";
import { SwitchGame } from "./SwitchGame";
import type { GameProps } from "./types";

export const GAMES: Record<ExerciseId, ComponentType<GameProps>> = {
  arrows: ArrowsGame,
  search: SearchGame,
  schulte: SchulteGame,
  differences: DifferencesGame,
  corsi: CorsiGame,
  lastn: LastnGame,
  backward: BackwardGame,
  series: SeriesGame,
  matrix: MatrixGame,
  sprint: SprintGame,
  compare: CompareGame,
  switch: SwitchGame,
};

/** Вправи з фіксованою складністю — рівень не показуємо. */
export const FIXED_LEVEL: ReadonlySet<ExerciseId> = new Set(["schulte"]);
