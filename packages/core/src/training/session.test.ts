import { describe, expect, it } from "vitest";
import { levelShare, nextLevel } from "./adaptive";
import { EXERCISES, findExercise } from "./exercises";
import { arrowsTrials, compareTrial, searchRound, switchTrials } from "./focus";
import { matrixQuestion } from "./matrix";
import { createRng } from "./random";
import { seriesQuestion } from "./series";
import { type PastAttempt, SESSION_LENGTH, sessionPlan } from "./session";

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 10, 18).getTime();
const at = (daysAgo: number, exercise: string, score = 5, level = 3): PastAttempt => ({
  exercise,
  score,
  level,
  at: NOW - daysAgo * DAY,
});

describe("сесія дня", () => {
  it("чотири вправи з різних сфер", () => {
    const plan = sessionPlan([], NOW);
    expect(plan).toHaveLength(SESSION_LENGTH);
    expect(new Set(plan.map((s) => findExercise(s.id)?.skill)).size).toBe(SESSION_LENGTH);
    expect(plan.every((s) => !s.done)).toBe(true);
  });

  it("не змінюється протягом дня і позначає зроблене", () => {
    const before = sessionPlan([at(1, "corsi")], NOW);
    const first = before[0]?.id as string;
    const after = sessionPlan([at(1, "corsi"), at(0, first)], NOW);
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    expect(after.map((s) => s.done)).toEqual([true, false, false, false]);
  });

  it("за тиждень доходить черга до кожної вправи", () => {
    const attempts: PastAttempt[] = [];
    for (let d = 0; d < 7; d++)
      for (const s of sessionPlan(attempts, NOW + d * DAY))
        attempts.push({ exercise: s.id, score: 5, level: 3, at: NOW + d * DAY });
    expect(new Set(attempts.map((a) => a.exercise)).size).toBe(EXERCISES.length);
  });

  it("слабша сфера трапляється частіше", () => {
    const attempts: PastAttempt[] = [];
    const count: Record<string, number> = {};
    for (let d = 0; d < 28; d++)
      for (const s of sessionPlan(attempts, NOW + d * DAY)) {
        const skill = findExercise(s.id)?.skill as string;
        count[skill] = (count[skill] ?? 0) + 1;
        // Гнучкість на найвищому рівні, решта на найнижчих.
        attempts.push({
          exercise: s.id,
          score: skill === "flexibility" ? 100 : s.id === "search" ? 90 : 0,
          level: skill === "flexibility" ? 10 : 1,
          at: NOW + d * DAY,
        });
      }
    expect(count.flexibility).toBeLessThan(count.memory as number);
  });
});

describe("нові вправи", () => {
  it("стрілки: одна кнопка дає половину", () => {
    const t = arrowsTrials(createRng(1));
    expect(t.filter((x) => x.right)).toHaveLength(t.length / 2);
    expect(t.filter((x) => x.right && x.same)).toHaveLength(t.length / 4);
  });

  it("зміна правил: відповідь відповідає правилу, п'ятірок немає", () => {
    for (const t of switchTrials(createRng(2))) {
      expect(t.digit).not.toBe(5);
      expect(t.right).toBe(t.rule === "parity" ? t.digit % 2 === 0 : t.digit > 5);
    }
  });

  it("порівняння і пошук", () => {
    const rng = createRng(3);
    for (let i = 0; i < 100; i++) {
      const c = compareTrial(rng, 4);
      expect(c.top).toHaveLength(6);
      expect(c.top === c.bottom).toBe(c.same);
      const s = searchRound(rng, 5);
      expect(s.turns).toHaveLength(49);
      expect(s.target).toBeLessThan(49);
    }
  });

  it("нові рівні рядів і матриць мають цілі відповіді", () => {
    const rng = createRng(9);
    for (let i = 0; i < 200; i++) {
      const s = seriesQuestion(rng, 5);
      expect(new Set(s.options).size).toBe(4);
      expect(s.options).toContain(s.answer);
      expect(Number.isInteger(matrixQuestion(rng, 5).answer)).toBe(true);
    }
  });

  it("рівень росте й падає за своїм порогом", () => {
    expect(nextLevel("arrows", { score: 95, level: 9 })).toBe(10);
    expect(nextLevel("search", { score: 20, level: 2 })).toBe(3);
    expect(nextLevel("search", { score: 70, level: 2 })).toBe(1);
    expect(nextLevel("backward", { score: 6, level: 3 })).toBe(5);
    expect(levelShare("corsi")).toBe(0);
    expect(levelShare("arrows", { score: 95, level: 10 })).toBe(1);
  });
});
