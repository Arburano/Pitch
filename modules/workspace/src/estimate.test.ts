import { describe, expect, it } from "vitest";
import { suggestEstimates } from "./estimate";

type T = Parameters<typeof suggestEstimates>[0][number];
const task = (id: string, title: string, x: Partial<T> = {}): T => ({
  id,
  title,
  projectId: null,
  status: "todo",
  estimateMin: null,
  ...x,
});
const done = (id: string, title: string, x: Partial<T> = {}) =>
  task(id, title, { status: "done", ...x });
const min = (n: number) => n * 60_000;

describe("suggestEstimates", () => {
  it("takes the median of the same task done before, measured time first", () => {
    const tasks = [
      task("now", "Оплатити інтернет"),
      done("a", "Оплатити інтернет", { estimateMin: 60 }),
      done("b", "Оплатити інтернет"),
      done("c", "Оплатити інтернет", { estimateMin: 8 }),
      done("d", "Прибрати квартиру", { estimateMin: 90 }),
    ];
    const tracked = new Map([
      ["a", min(7)],
      ["b", min(12)],
    ]);
    expect(suggestEstimates(tasks, tracked)).toEqual([
      { taskId: "now", minutes: 10, basis: "same", samples: 3 },
    ]);
  });

  it("falls back to similar titles, then to the project", () => {
    const tasks = [
      task("lesson", "Урок: Past Simple", { projectId: "en" }),
      task("essay", "Есе", { projectId: "en" }),
      done("a", "Урок: Present Perfect", { projectId: "en", estimateMin: 25 }),
      done("b", "Слова", { projectId: "en", estimateMin: 15 }),
      done("c", "Аудіювання", { projectId: "en", estimateMin: 35 }),
    ];
    expect(suggestEstimates(tasks, new Map())).toEqual([
      { taskId: "lesson", minutes: 25, basis: "project", samples: 3 },
      { taskId: "essay", minutes: 25, basis: "project", samples: 3 },
    ]);
    const near = [
      task("x", "Урок англійської"),
      done("y", "Уроки англійської", { estimateMin: 40 }),
    ];
    expect(suggestEstimates(near, new Map())[0]).toMatchObject({ minutes: 40, basis: "same" });
  });

  it("stays silent without history, for short accidental timers and set estimates", () => {
    const tasks = [
      task("a", "Нова справа"),
      task("b", "З оцінкою", { estimateMin: 20 }),
      done("c", "Нова справа"),
    ];
    expect(suggestEstimates(tasks, new Map([["c", min(1)]]))).toEqual([]);
  });
});
