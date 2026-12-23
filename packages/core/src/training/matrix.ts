import type { Level5 } from "./adaptive";
import { answerOptions, pick, type Rng, randInt } from "./random";

/**
 * Числові матриці 3×3 (логіка): рядки й стовпці підкоряються одному правилу,
 * права нижня клітинка прихована.
 */
export type MatrixRule =
  | "rowStep"
  | "rowSum"
  | "rowPlusCol"
  | "rowProduct"
  | "rowTimesCol"
  | "rowDouble"
  | "rowLess";

const RULES: Record<Level5, MatrixRule[]> = {
  1: ["rowStep", "rowSum"],
  2: ["rowSum", "rowPlusCol", "rowProduct"],
  3: ["rowPlusCol", "rowProduct", "rowTimesCol"],
  4: ["rowTimesCol", "rowDouble"],
  5: ["rowDouble", "rowLess"],
};

export interface MatrixQuestion {
  /** 9 чисел по рядках; останнє — відповідь (у UI показується «?»). */
  cells: number[];
  answer: number;
  options: number[];
  rule: MatrixRule;
}

function build(rng: Rng, rule: MatrixRule): number[] {
  const cells: number[] = [];
  switch (rule) {
    case "rowStep": {
      // кожен рядок — арифметична прогресія з одним кроком
      const d = randInt(rng, 2, 6);
      for (let r = 0; r < 3; r++) {
        const a = randInt(rng, 1, 20);
        cells.push(a, a + d, a + 2 * d);
      }
      return cells;
    }
    case "rowSum": {
      // сума рядка однакова
      const sum = randInt(rng, 15, 40);
      for (let r = 0; r < 3; r++) {
        const a = randInt(rng, 1, sum - 10);
        const b = randInt(rng, 1, sum - a - 1);
        cells.push(a, b, sum - a - b);
      }
      return cells;
    }
    case "rowDouble":
    case "rowLess": {
      // третє = подвоєна сума; або добуток без першого
      for (let r = 0; r < 3; r++) {
        const a = randInt(rng, 2, 9);
        const b = randInt(rng, 2, 9);
        cells.push(a, b, rule === "rowDouble" ? 2 * (a + b) : a * b - a);
      }
      return cells;
    }
    case "rowPlusCol": {
      const rows = [randInt(rng, 1, 9), randInt(rng, 10, 19), randInt(rng, 20, 29)];
      const cols = [0, randInt(rng, 2, 5), randInt(rng, 6, 9)];
      for (const r of rows) for (const c of cols) cells.push(r + c);
      return cells;
    }
    case "rowProduct": {
      // третє = перше × друге
      for (let r = 0; r < 3; r++) {
        const a = randInt(rng, 2, 9);
        const b = randInt(rng, 2, 9);
        cells.push(a, b, a * b);
      }
      return cells;
    }
    case "rowTimesCol": {
      const rows = [randInt(rng, 1, 3), randInt(rng, 4, 6), randInt(rng, 7, 9)];
      const cols = [randInt(rng, 1, 3), randInt(rng, 4, 6), randInt(rng, 7, 9)];
      for (const r of rows) for (const c of cols) cells.push(r * c);
      return cells;
    }
  }
}

export function matrixQuestion(rng: Rng, level: Level5): MatrixQuestion {
  const rule = pick(rng, RULES[level]);
  const cells = build(rng, rule);
  const answer = cells[8] as number;
  return { cells, answer, options: answerOptions(rng, answer), rule };
}

export const MATRIX_LENGTH = 8;

export function matrixLevel(index: number, start: Level5 = 1): Level5 {
  const base = index < 3 ? 1 : index < 6 ? 2 : 3;
  return Math.max(base, start) as Level5;
}
