import { BENCHMARKS, type BenchmarkId, type BenchmarkScore } from "./score";

export interface ResultRow extends BenchmarkScore {
  runId: string;
  test: string;
  /** touch / mouse. */
  input: string;
  at: number;
}

export interface BenchmarkRun {
  id: string;
  input: string;
  /** Коли почато. */
  at: number;
  results: Partial<Record<BenchmarkId, BenchmarkScore>>;
  complete: boolean;
}

const DAY = 86_400_000;
/** Другу перевірку робимо за кілька днів: перша здебільшого вчить самих завдань. */
export const SECOND_AFTER_DAYS = 2;
export const BENCHMARK_WEEKS = [2, 4, 8, 0] as const;

/** Рядки з бази → перевірки в порядку часу. */
export function benchmarkRuns(rows: readonly ResultRow[]): BenchmarkRun[] {
  const runs = new Map<string, BenchmarkRun>();
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    const info = BENCHMARKS.find((b) => b.id === r.test);
    if (!info) continue;
    const run = runs.get(r.runId) ?? {
      id: r.runId,
      input: r.input,
      at: r.at,
      results: {},
      complete: false,
    };
    run.results[info.id] ??= { value: r.value, spread: r.spread, trials: r.trials };
    run.complete = BENCHMARKS.every((b) => run.results[b.id]);
    runs.set(r.runId, run);
  }
  return [...runs.values()];
}

export type CheckState =
  | { kind: "first" }
  /** Час проходити: друга (точка відліку) чи чергова. */
  | { kind: "due"; second: boolean }
  | { kind: "wait"; second: boolean; at: number }
  /** Нагадування вимкнено. */
  | { kind: "off" };

/** `weeks` — як часто повторювати; 0 — лише коли захочеться. */
export function checkState(runs: readonly BenchmarkRun[], weeks: number, now: number): CheckState {
  const done = runs.filter((r) => r.complete);
  const last = done.at(-1);
  if (!last) return { kind: "first" };
  const second = done.length === 1;
  if (!second && weeks === 0) return { kind: "off" };
  const at = last.at + (second ? SECOND_AFTER_DAYS : weeks * 7) * DAY;
  // Кілька годин запасу: перевіряємось у той самий час доби, а не хвилина в хвилину.
  return now >= at - DAY / 6 ? { kind: "due", second } : { kind: "wait", second, at };
}

/** Незавершена перевірка, яку ще можна продовжити: почата за останні 2 години на цьому пристрої. */
export function openRun(
  runs: readonly BenchmarkRun[],
  input: string,
  now: number,
): BenchmarkRun | undefined {
  const last = runs.at(-1);
  return last && !last.complete && last.input === input && now - last.at < DAY / 12
    ? last
    : undefined;
}

/**
 * З чим порівнювати: друга завершена перевірка на такому ж пристрої. undefined — точки відліку
 * ще немає або `run` сама нею є.
 */
export function baselineFor(
  runs: readonly BenchmarkRun[],
  run: BenchmarkRun,
): BenchmarkRun | undefined {
  const own = runs.filter((r) => r.complete && r.input === run.input);
  const at = own.findIndex((r) => r.id === run.id);
  return at >= 2 ? own[1] : undefined;
}
