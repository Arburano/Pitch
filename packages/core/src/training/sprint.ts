import type { Level5 } from "./adaptive";
import { answerOptions, pick, type Rng, randInt } from "./random";

/** Усний рахунок на швидкість: 60 с, складність росте з кількістю правильних. */
export const SPRINT_SECONDS = 60;

export interface SprintProblem {
  a: number;
  b: number;
  op: "+" | "−" | "×" | "÷";
  answer: number;
  options: number[];
}

export function sprintLevel(correct: number, start: Level5 = 1): Level5 {
  const base = correct < 8 ? 1 : correct < 18 ? 2 : 3;
  return Math.max(base, start) as Level5;
}

export function sprintProblem(rng: Rng, level: Level5): SprintProblem {
  const op = pick(rng, level === 1 ? (["+", "−"] as const) : (["+", "−", "×", "÷"] as const));
  const max = level === 1 ? 20 : ([0, 0, 50, 100, 200, 500][level] ?? 100);
  let a: number;
  let b: number;
  let answer: number;
  switch (op) {
    case "+":
      a = randInt(rng, 2, max);
      b = randInt(rng, 2, max);
      answer = a + b;
      break;
    case "−":
      a = randInt(rng, 5, max);
      b = randInt(rng, 1, a - 1); // відповідь ≥ 1
      answer = a - b;
      break;
    case "×": {
      const top = [0, 0, 9, 15, 25, 40][level] ?? 15;
      a = randInt(rng, 2, top);
      b = randInt(rng, 2, 9);
      answer = a * b;
      break;
    }
    case "÷": {
      const top = [0, 0, 9, 15, 25, 40][level] ?? 15;
      b = randInt(rng, 2, 9);
      answer = randInt(rng, 2, top);
      a = answer * b; // ділиться націло
      break;
    }
  }
  return { a, b, op, answer, options: answerOptions(rng, answer) };
}
