import type { GameResult } from "../results";

/** Пропси кожної гри: `startLevel` — з адаптивної складності (`nextLevel`). */
export interface GameProps {
  startLevel: number;
  onFinish: (r: GameResult) => void;
}
