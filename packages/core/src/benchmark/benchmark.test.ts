import { describe, expect, it } from "vitest";
import { createRng } from "../training/random";
import {
  BENCHMARKS,
  type BenchmarkScore,
  baselineFor,
  benchmarkRuns,
  changeScore,
  changeTrials,
  checkState,
  countScore,
  FIGURE_PLAN,
  figureQuestion,
  median,
  moveDots,
  openRun,
  type ResultRow,
  ROTATION_FIGURES,
  rateScore,
  reactionScore,
  rotationTrial,
  sameFigure,
  TRACK_RADIUS,
  trackDots,
  trackingScore,
  trailLabel,
  trailPoints,
  trailsScore,
  verdict,
} from "./index";

const DAY = 86_400_000;
const T0 = new Date(2026, 5, 1, 10).getTime();
const run = (id: string, at: number, input = "mouse", tests = 6): ResultRow[] =>
  BENCHMARKS.slice(0, tests).map((b, i) => ({
    runId: id,
    test: b.id,
    input,
    at: at + i * 60_000,
    value: 10,
    spread: 1,
    trials: 20,
  }));

describe("оцінки", () => {
  it("реакція: медіана без натисків наперед", () => {
    expect(median([3, 1, 2, 10])).toBe(2.5);
    const s = reactionScore([90, 400, 420, 440, 5000]);
    expect([s.value, s.trials]).toEqual([420, 3]);
    expect(s.spread).toBeGreaterThan(0);
  });

  it("пам'ять: натискати завжди те саме дає нуль", () => {
    const trials = changeTrials(createRng(1));
    const always = trials.map((t) => ({ size: t.size, changed: t.changed, saidChanged: true }));
    expect(changeScore(always).value).toBe(0);
    const perfect = trials.map((t) => ({
      size: t.size,
      changed: t.changed,
      saidChanged: t.changed,
    }));
    expect(changeScore(perfect).value).toBe(5);
    expect(changeScore(perfect).spread).toBeGreaterThan(0);
  });

  it("решта показників", () => {
    expect(rateScore([1, 2, 3].map(() => ({ ok: true, ms: 2000 }))).value).toBe(30);
    expect(rateScore([true, false].map((ok) => ({ ok, ms: 1000 }))).value).toBe(0);
    expect(countScore(12, 12)).toMatchObject({ value: 12, trials: 12 });
    expect(countScore(12, 12).spread).toBeGreaterThan(0);
    expect(trailsScore([1000, 2000, 1000, 2000], 2).value).toBe(3);
    expect(
      trackingScore([
        { load: 3, correct: 3 },
        { load: 5, correct: 4 },
      ]).value,
    ).toBe(3.5);
  });

  it("випадкове коливання не називає зміною", () => {
    // Та сама людина двічі, 400 разів: справжніх змін немає.
    const rng = createRng(7);
    const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const attempt = () => reactionScore(Array.from({ length: 36 }, () => 430 + 75 * normal()));
    let changed = 0;
    for (let i = 0; i < 400; i++) if (verdict("lower", attempt(), attempt()) !== "same") changed++;
    expect(changed / 400).toBeLessThan(0.03);
  });

  it("помічає справжню зміну й напрямок", () => {
    const s = (value: number): BenchmarkScore => ({ value, spread: 10, trials: 36 });
    expect(verdict("lower", s(480), s(400))).toBe("better");
    expect(verdict("higher", s(480), s(400))).toBe("worse");
    expect(verdict("lower", s(480), s(460))).toBe("same");
  });
});

describe("розклад", () => {
  it("перша, друга за два дні, далі раз на N тижнів", () => {
    expect(checkState([], 4, T0).kind).toBe("first");
    const one = benchmarkRuns(run("a", T0));
    expect(checkState(one, 4, T0 + DAY)).toMatchObject({ kind: "wait", second: true });
    expect(checkState(one, 4, T0 + 2 * DAY)).toEqual({ kind: "due", second: true });
    const two = benchmarkRuns([...run("a", T0), ...run("b", T0 + 2 * DAY)]);
    expect(checkState(two, 4, T0 + 20 * DAY)).toMatchObject({ kind: "wait", second: false });
    expect(checkState(two, 4, T0 + 30 * DAY)).toEqual({ kind: "due", second: false });
    expect(checkState(two, 0, T0 + 300 * DAY).kind).toBe("off");
  });

  it("незавершену можна продовжити, але вона не рахується", () => {
    const runs = benchmarkRuns(run("a", T0, "touch", 3));
    expect(checkState(runs, 4, T0).kind).toBe("first");
    expect(openRun(runs, "touch", T0 + 600_000)?.id).toBe("a");
    expect(openRun(runs, "mouse", T0 + 600_000)).toBeUndefined();
    expect(openRun(runs, "touch", T0 + DAY)).toBeUndefined();
  });

  it("порівнює з другою перевіркою на такому ж пристрої", () => {
    const runs = benchmarkRuns([
      ...run("a", T0),
      ...run("p", T0 + DAY, "touch"),
      ...run("b", T0 + 2 * DAY),
      ...run("c", T0 + 30 * DAY),
    ]);
    const of = (id: string) => runs.find((r) => r.id === id) as (typeof runs)[number];
    expect(baselineFor(runs, of("c"))?.id).toBe("b");
    expect(baselineFor(runs, of("b"))).toBeUndefined();
    expect(baselineFor(runs, of("p"))).toBeUndefined();
  });
});

describe("завдання", () => {
  it("фігури для повороту не збігаються зі своїм відбитком", () => {
    const key = (cells: readonly (readonly [number, number])[]) => {
      const x0 = Math.min(...cells.map((c) => c[0]));
      const y0 = Math.min(...cells.map((c) => c[1]));
      return cells
        .map(([x, y]) => `${x - x0},${y - y0}`)
        .sort()
        .join(" ");
    };
    for (const figure of ROTATION_FIGURES) {
      let turned = figure.map(([x, y]) => [-x, y] as const);
      for (let i = 0; i < 4; i++) {
        expect(key(turned)).not.toBe(key(figure));
        turned = turned.map(([x, y]) => [-y, x] as const);
      }
    }
    const rng = createRng(3);
    for (let i = 0; i < 100; i++) {
      const t = rotationTrial(rng);
      expect(t.left).not.toBe(t.right);
    }
  });

  it("матриця фігур: шість різних варіантів, один правильний", () => {
    const rng = createRng(5);
    for (let i = 0; i < 40; i++)
      for (const varying of FIGURE_PLAN) {
        const q = figureQuestion(rng, varying);
        const answer = q.cells[8];
        if (!answer) throw new Error("no answer");
        expect(q.options.filter((o) => sameFigure(o, answer))).toHaveLength(1);
        expect(new Set(q.options.map((o) => JSON.stringify(o))).size).toBe(6);
      }
  });

  it("точки не виходять за поле і не змінюють швидкості", () => {
    let dots = trackDots(createRng(2));
    const speed = (d: (typeof dots)[number]) => Math.round(Math.hypot(d.vx, d.vy));
    for (let i = 0; i < 600; i++) dots = moveDots(dots, 16);
    for (const d of dots) {
      expect(Math.min(d.x, d.y)).toBeGreaterThanOrEqual(TRACK_RADIUS);
      expect(Math.max(d.x, d.y)).toBeLessThanOrEqual(100 - TRACK_RADIUS);
      expect(speed(d)).toBe(24);
    }
  });

  it("зміна — завжди фігура, якої не було", () => {
    for (const t of changeTrials(createRng(4))) {
      const shown = t.items.some((i) => i.shape === t.probe.shape);
      expect(shown).toBe(!t.changed);
      expect(t.items.some((i) => i.cell === t.probe.cell)).toBe(true);
    }
  });

  it("ланцюжок чергує числа й літери", () => {
    expect([0, 1, 2, 3].map((o) => trailLabel(o, "АБВГ"))).toEqual(["1", "А", "2", "Б"]);
    const points = trailPoints(createRng(1), 4, 5);
    expect(points).toHaveLength(15);
    for (const p of points) expect(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1).toBe(true);
  });
});
