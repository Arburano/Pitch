import { pick, type Rng, randInt, shuffle } from "../training/random";

/**
 * Швидкий тест: чотири етапи по черзі, після них — профіль. Балів інших людей у нас немає
 * (чесних вільних норм за віком не існує), тож 100 — межа самого тесту, а порівнюємо із собою.
 */
export type QuickStageId = "attention" | "memory" | "logic" | "speed";
export type QuickTestId = `quick-${QuickStageId}`;
export interface QuickStage {
  id: QuickStageId;
  /** Скільки часу на результат; у пам'яті часу немає, рахується довжина. */
  limitMs?: number;
  /** Варіантів відповіді: щоб відняти вгадане. */
  options: number;
  /** Показник, за який дається 100. */
  top: number;
}
export const QUICK_STAGES: readonly QuickStage[] = [
  { id: "attention", limitMs: 45_000, options: 3, top: 75 },
  { id: "memory", options: 1, top: 9 },
  { id: "logic", limitMs: 60_000, options: 4, top: 30 },
  { id: "speed", limitMs: 45_000, options: 3, top: 45 },
];
/** Правильних відповідей для розминки перед відліком. */
export const QUICK_WARMUP = 2;

/** Правильних за хвилину з поправкою на вгадування: хто тисне навмання, має близько нуля. */
export function netRate(hits: number, misses: number, options: number, ms: number): number {
  return ms > 0 ? (Math.max(0, hits - misses / (options - 1)) * 60_000) / ms : 0;
}
export function quickPoints(id: QuickStageId, value: number): number {
  const top = QUICK_STAGES.find((s) => s.id === id)?.top ?? 1;
  return Math.round(Math.min(1, Math.max(0, value / top)) * 100);
}

// ── Увага: стрілка в одному шестикутнику серед багатьох ───────────────────
export type Direction = "left" | "up" | "right";
export const DIRECTIONS: readonly Direction[] = ["left", "up", "right"];
/** Після стількох відповідей стрілки з'являються й у решти шестикутників. */
export const LURES_AFTER = 10;
export interface HexTrial {
  target: number;
  answer: Direction;
  /** Стрілки решти клітинок; порожньо, поки завада не ввімкнена. */
  lures: Direction[];
}
export function hexTrial(rng: Rng, cells: number, answered: number, previous?: number): HexTrial {
  const free = Array.from({ length: cells }, (_, i) => i).filter((i) => i !== previous);
  return {
    target: pick(rng, free),
    answer: pick(rng, DIRECTIONS),
    lures:
      answered >= LURES_AFTER ? Array.from({ length: cells }, () => pick(rng, DIRECTIONS)) : [],
  };
}

// ── Пам'ять: порядок, у якому спалахували кола ────────────────────────────
export const ORDER_FROM = 3;
export const ORDER_TO = 9;
/** Від цієї довжини поруч плавають зайві кола. */
export const ORDER_DRIFT = 5;
export interface FieldPoint {
  x: number;
  y: number;
}
/** Точки на полі 0…1, що не торкаються одна одної: по одній у клітинці сітки. */
export function orderPoints(rng: Rng, count: number, cols: number, rows: number): FieldPoint[] {
  return shuffle(
    rng,
    Array.from({ length: cols * rows }, (_, i) => i),
  )
    .slice(0, count)
    .map((cell) => ({
      x: ((cell % cols) + 0.5 + (rng() - 0.5) * 0.3) / cols,
      y: (Math.floor(cell / cols) + 0.5 + (rng() - 0.5) * 0.3) / rows,
    }));
}
export interface OrderState {
  length: number;
  /** Невдалих спроб поспіль на цій довжині. */
  fails: number;
  best: number;
  done: boolean;
}
export const ORDER_START: OrderState = {
  length: ORDER_FROM,
  fails: 0,
  best: ORDER_FROM - 1,
  done: false,
};
/** Вдалося — довжина росте; дві невдачі поспіль на одній довжині — кінець. */
export function orderNext(s: OrderState, right: boolean): OrderState {
  if (right)
    return {
      length: Math.min(ORDER_TO, s.length + 1),
      fails: 0,
      best: s.length,
      done: s.length >= ORDER_TO,
    };
  return { ...s, fails: s.fails + 1, done: s.fails >= 1 };
}

// ── Логіка: додавання й віднімання фігур 2×2 ──────────────────────────────
/** З цієї відповіді трапляється мінус. */
export const MINUS_AFTER = 5;
export interface FigureTrial {
  a: number;
  b: number;
  op: "plus" | "minus";
  answer: number;
  options: number[];
}
export const figureResult = (a: number, b: number, op: "plus" | "minus") =>
  op === "plus" ? a | b : a & ~b;
export function figureTrial(rng: Rng, op: "plus" | "minus"): FigureTrial {
  let a = 0;
  let b = 0;
  // Без очевидного: обидва поля різні, а результат не дорівнює верхньому.
  do {
    a = randInt(rng, 1, 15);
    b = randInt(rng, 1, 15);
  } while (a === b || figureResult(a, b, op) === a);
  const answer = figureResult(a, b, op);
  const near = [a, b, a ^ b, a & b, a | b, a & ~b, b & ~a].filter((m) => m !== answer);
  const flips = [1, 2, 4, 8].map((bit) => answer ^ bit);
  const lures = [...new Set([...shuffle(rng, near).slice(0, 2), ...shuffle(rng, flips), ...near])];
  return { a, b, op, answer, options: shuffle(rng, [answer, ...lures.slice(0, 3)]) };
}

// ── Швидкість: такий самий візерунок на орбіті ────────────────────────────
export const PATTERN_DOTS = 3;
export interface PatternTrial {
  centre: number[];
  options: number[][];
  answer: number;
  /** Де стоїть перша фігура на орбіті, радіани. */
  angle: number;
}
const sameDots = (a: readonly number[], b: readonly number[]) => a.join() === b.join();
/** Візерунок — точки на сітці 3×3; чужі відрізняються місцем однієї точки. */
export function patternTrial(rng: Rng, choices = 3): PatternTrial {
  const cells = Array.from({ length: 9 }, (_, i) => i);
  const centre = shuffle(rng, cells).slice(0, PATTERN_DOTS).sort();
  const options = [centre];
  while (options.length < choices) {
    const moved = [...centre];
    moved[randInt(rng, 0, PATTERN_DOTS - 1)] = pick(
      rng,
      cells.filter((c) => !centre.includes(c)),
    );
    moved.sort();
    if (!options.some((o) => sameDots(o, moved))) options.push(moved);
  }
  const mixed = shuffle(rng, options);
  return {
    centre,
    options: mixed,
    answer: mixed.findIndex((o) => sameDots(o, centre)),
    angle: rng() * Math.PI * 2,
  };
}

// ── Профіль ───────────────────────────────────────────────────────────────
export interface QuickRun {
  id: string;
  at: number;
  input: string;
  values: Record<QuickStageId, number>;
}
export function quickRuns(
  rows: readonly { runId: string; test: string; value: number; input: string; at: number }[],
): QuickRun[] {
  const runs = new Map<
    string,
    Omit<QuickRun, "values"> & { values: Partial<QuickRun["values"]> }
  >();
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    const stage = QUICK_STAGES.find((s) => `quick-${s.id}` === r.test);
    if (!stage) continue;
    const run = runs.get(r.runId) ?? { id: r.runId, at: r.at, input: r.input, values: {} };
    run.values[stage.id] = r.value;
    runs.set(r.runId, run);
  }
  return [...runs.values()].filter((r): r is QuickRun =>
    QUICK_STAGES.every((s) => r.values[s.id] !== undefined),
  );
}
/** Де найбільше місця для росту: найнижчий бал. */
export function growthStage(values: QuickRun["values"]): QuickStageId {
  return QUICK_STAGES.reduce<QuickStageId>(
    (low, s) => (quickPoints(s.id, values[s.id]) < quickPoints(low, values[low]) ? s.id : low),
    "attention",
  );
}
