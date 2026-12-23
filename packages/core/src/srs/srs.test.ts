import { describe, expect, it } from "vitest";
import {
  buildQueue,
  describeInterval,
  gradeCard,
  newSrsState,
  previewCard,
  recallNow,
  type SrsState,
} from "./index";

const NOW = Date.UTC(2026, 11, 1);
const MIN = 60_000;
const DAY = 86_400_000;

describe("scheduler", () => {
  it("walks a new card through the learning steps to a review", async () => {
    const first = await gradeCard(newSrsState(NOW), 3, NOW);
    expect(first).toMatchObject({ state: 1, reps: 1, learningSteps: 1, lastReview: NOW });
    expect(first.due - NOW).toBe(10 * MIN);
    const second = await gradeCard(first, 3, first.due);
    expect(second.state).toBe(2);
    expect(second.due - first.due).toBeGreaterThanOrEqual(DAY);
    const third = await gradeCard(second, 3, second.due);
    expect(third.scheduledDays).toBeGreaterThan(second.scheduledDays);
    expect(third.elapsedDays).toBe(second.scheduledDays);
  });

  it("sends a forgotten card back to learning", async () => {
    let s = await gradeCard(newSrsState(NOW), 4, NOW);
    expect(s.state).toBe(2);
    s = await gradeCard(s, 1, s.due);
    expect(s).toMatchObject({ state: 3, lapses: 1 });
  });

  it("previews growing intervals", async () => {
    const p = await previewCard(newSrsState(NOW), NOW);
    expect(p[1]).toBeLessThan(p[2]);
    expect(p[2]).toBeLessThan(p[3]);
    expect(p[3]).toBeLessThan(p[4]);
  });

  it("estimates recall", async () => {
    const fresh = newSrsState(NOW);
    expect(await recallNow(fresh, NOW)).toBeNull();
    const s = await gradeCard(fresh, 4, NOW);
    expect(await recallNow(s, NOW)).toBeCloseTo(1);
    expect(await recallNow(s, NOW + s.stability * DAY)).toBeCloseTo(0.9, 1);
  });

  it("names intervals", () => {
    expect(describeInterval(30_000)).toEqual({ unit: "minutes", value: 1 });
    expect(describeInterval(3 * 60 * MIN)).toEqual({ unit: "hours", value: 3 });
    expect(describeInterval(3 * DAY)).toEqual({ unit: "days", value: 3 });
    expect(describeInterval(60 * DAY)).toEqual({ unit: "months", value: 2 });
    expect(describeInterval(548 * DAY)).toEqual({ unit: "years", value: 1.5 });
  });
});

describe("buildQueue", () => {
  const card = (id: string, state: number, due: number, createdAt = 0) => ({
    ...(newSrsState(NOW) as SrsState),
    id,
    state,
    due,
    createdAt,
  });

  it("orders learning, reviews and new cards", () => {
    const cards = [
      card("n2", 0, NOW, 2),
      card("n1", 0, NOW, 1),
      card("r1", 2, NOW - 3),
      card("r2", 2, NOW - 2),
      card("r3", 2, NOW - 1),
      card("later", 2, NOW + DAY),
      card("l", 1, NOW - 1),
    ];
    expect(buildQueue(cards, NOW).map((c) => c.id)).toEqual(["l", "r1", "r2", "r3", "n1", "n2"]);
  });

  it("limits new cards per day", () => {
    const cards = [1, 2, 3, 4].map((i) => card(`n${i}`, 0, NOW, i));
    expect(buildQueue(cards, NOW, 1, 3).map((c) => c.id)).toEqual(["n1", "n2"]);
    expect(buildQueue(cards, NOW, 5, 3)).toEqual([]);
  });

  it("shows a learning card early when nothing else is left", () => {
    const soon = card("soon", 1, NOW + 5 * MIN);
    expect(buildQueue([soon], NOW)).toEqual([soon]);
    expect(buildQueue([soon, card("n", 0, NOW)], NOW).map((c) => c.id)).toEqual(["n"]);
    expect(buildQueue([card("far", 1, NOW + 60 * MIN)], NOW)).toEqual([]);
  });
});
