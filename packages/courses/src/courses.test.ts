import { describe, expect, it } from "vitest";
import {
  COURSES,
  cosine,
  courseProgress,
  current,
  currentCourse,
  DEMOS,
  divider,
  encodeBpe,
  GATES,
  GPUS,
  kvBytes,
  ledResistor,
  lessonMinutes,
  MODELS,
  type ModelSpec,
  modelParams,
  nextE12,
  parseLesson,
  place,
  QUANTS,
  quantize,
  rcCharge,
  recallCurve,
  softmax,
  topP,
  trainBpe,
} from "./index";

const model = (id: string) => MODELS.find((m) => m.id === id) as ModelSpec;
const gpu = (id: string) => GPUS.find((g) => g.id === id) as (typeof GPUS)[number];
const GIB = 1024 ** 3;

describe("course content", async () => {
  const all = await Promise.all(COURSES.map(async (c) => ({ info: c, lessons: await c.load() })));

  it.each(all)("$info.id: lessons match the outline and are complete", ({ info, lessons }) => {
    expect(lessons.map((l) => l.id)).toEqual(info.lessons);
    for (const l of lessons) {
      const where = `${info.id}/${l.id}`;
      expect(l.title, where).not.toBe("");
      expect(l.blocks.length, where).toBeGreaterThan(4);
      expect(l.quiz.length, where).toBeGreaterThanOrEqual(3);
      expect(l.cards.length, where).toBeGreaterThanOrEqual(3);
      for (const q of l.quiz) {
        expect(q.options.length, `${where}: ${q.q}`).toBeGreaterThanOrEqual(3);
        expect(new Set(q.options).size).toBe(q.options.length);
        expect(q.options[q.answer], `${where}: ${q.q}`).toBeTruthy();
        expect(q.why, `${where}: ${q.q}`).not.toBe("");
      }
      // Жирний текст закрито: інакше виділиться решта абзацу.
      expect(JSON.stringify(l).split("**").length % 2, where).toBe(1);
      expect(lessonMinutes(l)).toBeLessThan(12);
    }
  });

  it("uses every demo somewhere", () => {
    const used = new Set(
      all.flatMap(({ lessons }) =>
        lessons.flatMap((l) => l.blocks.flatMap((b) => (b.type === "demo" ? [b.id] : []))),
      ),
    );
    expect([...DEMOS].filter((d) => !used.has(d))).toEqual([]);
  });

  it("rejects broken lessons", () => {
    expect(() => parseLesson("x", "::demo nope")).toThrow(/unknown demo/);
    expect(() => parseLesson("x", "?? q\n+ a\n- b")).toThrow(/unfinished/);
    expect(() => parseLesson("x", "| a | b |\n| 1 |")).toThrow(/cells/);
  });
});

describe("numbers told in the LLM course", () => {
  it("counts weights like the real models", () => {
    expect(modelParams(model("8b")) / 1e9).toBeCloseTo(8.03, 2);
    expect(modelParams(model("3b")) / 1e9).toBeCloseTo(3.21, 2);
    expect(modelParams(model("14b")) / 1e9).toBeCloseTo(14.8, 1);
    expect(modelParams(model("70b")) / 1e9).toBeCloseTo(70.6, 1);
  });
  it("sizes weights and the KV cache", () => {
    const size = (id: string, bits: number) => place(model(id), bits, 0, gpu("5090")).weightsGiB;
    expect(size("8b", 16)).toBeCloseTo(15, 0);
    expect(size("8b", 8.5)).toBeCloseTo(7.95, 1);
    expect(size("8b", 4.89)).toBeCloseTo(4.58, 1);
    expect(size("14b", 5.7)).toBeCloseTo(9.8, 1);
    expect(kvBytes(model("8b"), 1)).toBe(128 * 1024);
    expect(kvBytes(model("8b"), 8192)).toBe(GIB);
    expect(kvBytes(model("14b"), 16384)).toBe(3 * GIB);
  });
  it("places layers: whole, in part, or none", () => {
    const q4 = QUANTS[3].bits;
    const whole = place(model("8b"), q4, 16384, gpu("3060"));
    expect(whole.full).toBe(true);
    expect(whole.usedGiB).toBeGreaterThan(6.5);
    expect(whole.usedGiB).toBeLessThan(7.6);
    const part = place(model("70b"), q4, 8192, gpu("4090"));
    expect(part.full).toBe(false);
    expect(part.gpuLayers).toBeGreaterThan(30);
    expect(part.gpuLayers).toBeLessThan(60);
    expect(part.usedGiB).toBeLessThanOrEqual(24);
    expect(part.tokensPerSecond).toBeLessThan(5);
    const none = place(model("8b"), q4, 4096, gpu("none"));
    expect(none.gpuLayers).toBe(0);
    expect(none.usedGiB).toBe(0);
    expect(none.tokensPerSecond).toBeLessThan(12);
  });
  it("samples: temperature and top-p", () => {
    const cold = softmax([2, 1, 0], 0.2);
    const hot = softmax([2, 1, 0], 2);
    expect(cold[0]).toBeGreaterThan(0.99);
    expect(hot[0]).toBeLessThan(0.6);
    const kept = topP([0.6, 0.3, 0.1], 0.8);
    expect(kept[0]).toBeCloseTo(2 / 3);
    expect(kept[2]).toBe(0);
  });
  it("merges the most frequent pairs first", () => {
    const merges = trainBpe("мама мала малого", 3);
    expect(merges[0]).toEqual(["м", "а"]);
    expect(encodeBpe("мама", merges.slice(0, 1))).toEqual(["ма", "ма"]);
    expect(encodeBpe("мама", [])).toHaveLength(4);
  });
  it("rounds weights to fewer levels", () => {
    const w = [0.9, -0.31, 0.05];
    const err = (bits: number) =>
      quantize(w, bits).reduce((s, v, i) => s + Math.abs(v - (w[i] as number)), 0);
    expect(err(8)).toBeLessThan(err(4));
    expect(err(4)).toBeLessThan(err(2));
  });
  it("compares directions", () => expect(cosine([1, 0], [0, 3])).toBe(0));
});

describe("electronics", () => {
  it("follows the lessons", () => {
    expect(current(12, 2000)).toBeCloseTo(0.006);
    expect(divider(5, 1000, 2000)).toBeCloseTo(3.33, 2);
    expect(ledResistor(5, 2, 0.01)).toBeCloseTo(300);
    expect(nextE12(300)).toBe(330);
    expect(nextE12(330)).toBe(330);
    expect(nextE12(9000)).toBe(10000);
    expect(rcCharge(1, 10_000, 100e-6, 1)).toBeCloseTo(0.632, 3);
    expect(GATES.XOR(true, false) && !GATES.NAND(true, true)).toBe(true);
  });
});

it("forgets slower after spaced reviews", () => {
  const without = recallCurve(30, []);
  const spaced = recallCurve(30, [1, 4, 12]);
  expect(without[30]).toBeLessThan(0.45);
  expect(spaced[30]).toBeGreaterThan(0.8);
});

describe("progress", () => {
  const course = { id: "c", lessons: ["a", "b", "d"] };
  const at = (lesson: string, correct: number, when = 1, id = "c") => ({
    course: id,
    lesson,
    correct,
    total: 3,
    at: when,
  });
  it("counts a lesson once two thirds are right, and keeps the best try", () => {
    expect(courseProgress(course, [at("a", 1)]).next).toBe("a");
    const p = courseProgress(course, [at("a", 2), at("a", 0, 5)]);
    expect([...p.done]).toEqual(["a"]);
    expect(p.next).toBe("b");
  });
  it("continues the course opened last and skips finished ones", () => {
    const other = { id: "o", lessons: ["x"] };
    const results = [at("a", 3, 5), at("x", 3, 9, "o")];
    expect(currentCourse([course, other], results)?.course.id).toBe("c");
    expect(currentCourse([course], [])).toBeNull();
  });
});
