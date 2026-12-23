import { describe, expect, it } from "vitest";
import {
  answerOptions,
  bestScore,
  CORSI_START,
  corsiCheck,
  corsiRound,
  corsiSequence,
  corsiStart,
  createRng,
  EXERCISES,
  exercisesOf,
  findExercise,
  isRecord,
  pick,
  randInt,
  SKILLS,
  schulteDone,
  schulteGrid,
  schulteStart,
  schulteTap,
  seriesLevel,
  seriesQuestion,
  shuffle,
  sprintLevel,
  sprintProblem,
} from "./index";

const seeds = Array.from({ length: 300 }, (_, i) => i + 1);

describe("random", () => {
  it("is deterministic per seed and stays in range", () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    const r = createRng(1);
    for (let i = 0; i < 500; i++) {
      const v = randInt(r, 3, 5);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(5);
    }
  });

  it("shuffle keeps elements, pick rejects empty", () => {
    expect(shuffle(createRng(3), [1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
    expect(() => pick(createRng(1), [])).toThrow();
  });

  it("answerOptions: 4 distinct, contains answer, no negatives for non-negative answers", () => {
    for (const seed of seeds) {
      const rng = createRng(seed);
      for (const answer of [0, 1, 2, 7, 150, -4]) {
        const opts = answerOptions(rng, answer);
        expect(opts).toHaveLength(4);
        expect(new Set(opts).size).toBe(4);
        expect(opts).toContain(answer);
        if (answer >= 0) expect(Math.min(...opts)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("exercise catalog", () => {
  it("every skill has an exercise and ids are unique", () => {
    for (const skill of SKILLS) expect(exercisesOf(skill).length).toBeGreaterThan(0);
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    expect(findExercise("nope")).toBeUndefined();
  });

  it("best score respects direction", () => {
    const schulte = findExercise("schulte");
    const corsi = findExercise("corsi");
    if (!schulte || !corsi) throw new Error();
    const at = (level: number, ...scores: number[]) => scores.map((score) => ({ score, level }));
    expect(bestScore(schulte, at(1, 30, 25, 40), 1)).toBe(25);
    expect(bestScore(corsi, [...at(3, 4, 6), ...at(5, 5)], 5)).toBe(6);
    expect(bestScore(corsi, [], 3)).toBeUndefined();
    expect(isRecord(schulte, { score: 24, level: 1 }, at(1, 25))).toBe(true);
    expect(isRecord(schulte, { score: 26, level: 1 }, at(1, 25))).toBe(false);
    expect(isRecord(corsi, { score: 3, level: 3 }, [])).toBe(false); // перша спроба
  });

  it("keeps records separate for each level", () => {
    const lastn = findExercise("lastn");
    if (!lastn) throw new Error();
    const history = [
      { score: 100, level: 1 },
      { score: 70, level: 4 },
    ];
    expect(bestScore(lastn, history, 4)).toBe(70);
    expect(isRecord(lastn, { score: 84, level: 4 }, history)).toBe(true);
    expect(isRecord(lastn, { score: 90, level: 1 }, history)).toBe(false);
  });
});

describe("schulte", () => {
  it("grid has every number once", () => {
    expect(schulteGrid(createRng(5)).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
  });

  it("counts mistakes and finishes after the last number", () => {
    let s = schulteStart(2);
    s = schulteTap(s, 2);
    expect(s).toMatchObject({ next: 1, mistakes: 1 });
    for (const n of [1, 2, 3, 4]) s = schulteTap(s, n);
    expect(schulteDone(s)).toBe(true);
    expect(schulteTap(s, 1)).toBe(s);
  });
});

describe("corsi", () => {
  it("sequences never repeat a cell twice in a row", () => {
    for (const seed of seeds) {
      const seq = corsiSequence(createRng(seed), 9);
      expect(seq).toHaveLength(9);
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
      for (const c of seq) expect(c).toBeGreaterThanOrEqual(0);
    }
  });

  it("checks input prefixes", () => {
    expect(corsiCheck([1, 2, 3], [1])).toBe("continue");
    expect(corsiCheck([1, 2, 3], [1, 3])).toBe("wrong");
    expect(corsiCheck([1, 2, 3], [1, 2, 3])).toBe("correct");
  });

  it("grows on success and ends after two fails at one length", () => {
    let s = corsiStart();
    s = corsiRound(s, true);
    expect(s).toMatchObject({ length: CORSI_START + 1, span: CORSI_START });
    s = corsiRound(s, false);
    expect(s.over).toBe(false);
    s = corsiRound(s, true);
    expect(s).toMatchObject({ span: CORSI_START + 1, failsAtLength: 0 });
    s = corsiRound(corsiRound(s, false), false);
    expect(s).toMatchObject({ over: true, span: CORSI_START + 1 });
    expect(corsiRound(s, true)).toBe(s);
  });

  it("steps down when the start was too long, so only a repeated length counts", () => {
    let s = corsiStart(6);
    s = corsiRound(corsiRound(s, false), false);
    expect(s).toMatchObject({ length: 5, span: 0, over: false });
    s = corsiRound(s, true);
    expect(s).toMatchObject({ length: 6, span: 5 });
    s = corsiRound(corsiRound(s, false), false);
    expect(s).toMatchObject({ span: 5, over: true });
  });
});

describe("series", () => {
  it("questions are consistent for every level", () => {
    for (const seed of seeds) {
      for (const level of [1, 2, 3] as const) {
        const q = seriesQuestion(createRng(seed), level);
        expect(q.shown).toHaveLength(5);
        expect(q.options).toContain(q.answer);
        expect(Number.isInteger(q.answer)).toBe(true);
      }
    }
  });

  it("levels ramp up 3/4/3", () => {
    expect(Array.from({ length: 10 }, (_, i) => seriesLevel(i))).toEqual([
      1, 1, 1, 2, 2, 2, 2, 3, 3, 3,
    ]);
  });
});

describe("sprint", () => {
  it("answers are correct positive integers", () => {
    const apply = {
      "+": (a: number, b: number) => a + b,
      "−": (a: number, b: number) => a - b,
      "×": (a: number, b: number) => a * b,
      "÷": (a: number, b: number) => a / b,
    };
    for (const seed of seeds) {
      for (const level of [1, 2, 3] as const) {
        const p = sprintProblem(createRng(seed), level);
        expect(apply[p.op](p.a, p.b)).toBe(p.answer);
        expect(Number.isInteger(p.answer)).toBe(true);
        expect(p.answer).toBeGreaterThan(0);
        expect(p.options).toContain(p.answer);
        if (level === 1) expect(["+", "−"]).toContain(p.op);
      }
    }
  });

  it("level grows with correct answers", () => {
    expect([0, 8, 18].map((c) => sprintLevel(c))).toEqual([1, 2, 3]);
    expect(sprintLevel(0, 2)).toBe(2);
  });
});
