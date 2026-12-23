/** Показник тесту і його похибка: наскільки він міг би змінитися просто від повтору. */
export interface BenchmarkScore {
  value: number;
  /** Стандартна похибка в тих самих одиницях. */
  spread: number;
  trials: number;
}

export type BenchmarkId = "reaction" | "tracking" | "change" | "trails" | "rotation" | "figures";

export interface BenchmarkInfo {
  id: BenchmarkId;
  better: "higher" | "lower";
}

/** Жоден із цих тестів не є щоденною вправою: інакше міряли б звичку до вправи. */
export const BENCHMARKS: readonly BenchmarkInfo[] = [
  { id: "reaction", better: "lower" }, // мс
  { id: "tracking", better: "higher" }, // точок
  { id: "change", better: "higher" }, // фігур у пам'яті
  { id: "trails", better: "lower" }, // секунд
  { id: "rotation", better: "higher" }, // правильних за хвилину
  { id: "figures", better: "higher" }, // правильних із 12
];

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: readonly number[]) => (xs.length ? sum(xs) / xs.length : 0);
function sd(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}
export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
/** Частка з поправкою: 12 з 12 не означає, що похибка нульова. */
const smooth = (x: number, n: number) => (x + 1) / (n + 2);
const varOf = (p: number, n: number) => (n > 0 ? (p * (1 - p)) / n : 0);

/** Швидше 150 мс людина не відповідає — це натиск наперед; довше 2 с — відволіклась. */
export function reactionScore(times: readonly number[]): BenchmarkScore {
  const valid = times.filter((t) => t >= 150 && t <= 2000);
  return {
    value: Math.round(median(valid)),
    spread: valid.length ? (1.2533 * sd(valid)) / Math.sqrt(valid.length) : 0,
    trials: valid.length,
  };
}

/** `correct` — скільки точок знайдено в кожній спробі; `loads` — скільки їх було. */
export function trackingScore(
  rounds: readonly { load: number; correct: number }[],
): BenchmarkScore {
  const loads = [...new Set(rounds.map((r) => r.load))];
  // Розкид рахуємо всередині однакового навантаження, а не між легкими й важкими.
  const variance = sum(
    loads.map((load) => {
      const own = rounds.filter((r) => r.load === load).map((r) => r.correct);
      return own.length * Math.max(sd(own), 0.4) ** 2;
    }),
  );
  return {
    value: mean(rounds.map((r) => r.correct)),
    spread: rounds.length ? Math.sqrt(variance) / rounds.length : 0,
    trials: rounds.length,
  };
}

export interface ChangeAnswer {
  size: number;
  changed: boolean;
  saidChanged: boolean;
}

/** Скільки фігур втримано (K Кована): N × (помічені зміни − хибні тривоги). */
export function changeScore(answers: readonly ChangeAnswer[]): BenchmarkScore {
  const sizes = [...new Set(answers.map((a) => a.size))];
  const parts = sizes.map((size) => {
    const yes = answers.filter((a) => a.size === size && a.changed);
    const no = answers.filter((a) => a.size === size && !a.changed);
    const hits = yes.filter((a) => a.saidChanged).length;
    const alarms = no.filter((a) => a.saidChanged).length;
    const rate = (x: number, n: number) => (n ? x / n : 0);
    return {
      k: size * Math.max(0, rate(hits, yes.length) - rate(alarms, no.length)),
      variance:
        size ** 2 *
        (varOf(smooth(hits, yes.length), yes.length) + varOf(smooth(alarms, no.length), no.length)),
    };
  });
  return {
    value: mean(parts.map((p) => p.k)),
    spread: parts.length ? Math.sqrt(sum(parts.map((p) => p.variance))) / parts.length : 0,
    trials: answers.length,
  };
}

/** Час на один ланцюжок, с. `steps` — мс між натисками, усі ланцюжки разом. */
export function trailsScore(steps: readonly number[], rounds: number): BenchmarkScore {
  return {
    value: sum(steps) / 1000 / rounds,
    spread: (sd(steps) * Math.sqrt(steps.length)) / 1000 / rounds,
    trials: steps.length,
  };
}

/** Правильні мінус хибні за хвилину: вгадування навмання дає близько нуля. */
export function rateScore(answers: readonly { ok: boolean; ms: number }[]): BenchmarkScore {
  const time = sum(answers.map((a) => a.ms));
  if (time <= 0) return { value: 0, spread: 0, trials: 0 };
  const rate = sum(answers.map((a) => (a.ok ? 1 : -1))) / time;
  const residual = sum(answers.map((a) => ((a.ok ? 1 : -1) - rate * a.ms) ** 2));
  return {
    value: Math.max(0, rate * 60_000),
    spread: (Math.sqrt(residual) / time) * 60_000,
    trials: answers.length,
  };
}

export function countScore(correct: number, total: number): BenchmarkScore {
  return {
    value: correct,
    spread: total * Math.sqrt(varOf(smooth(correct, total), total)),
    trials: total,
  };
}

export type Verdict = "better" | "worse" | "same";

/**
 * Скільки похибок має становити різниця. 2,5 — щоб без жодних справжніх змін хоч один із шести
 * тестів «змінювався» приблизно раз на 14 перевірок, а не раз на 4, як за звичних 1,96.
 */
const Z = 2.5;
/** Менше 5% не називаємо зміною за жодної похибки: день на день не схожий. */
const FLOOR = 0.05;

export function verdict(
  better: BenchmarkInfo["better"],
  before: BenchmarkScore,
  now: BenchmarkScore,
): Verdict {
  const diff = now.value - before.value;
  const noise = Math.max(Z * Math.hypot(before.spread, now.spread), Math.abs(before.value) * FLOOR);
  if (Math.abs(diff) <= noise) return "same";
  return diff > 0 === (better === "higher") ? "better" : "worse";
}
