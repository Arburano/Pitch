import { type Rng, randInt, shuffle } from "./random";

/**
 * «Останні N» (просторовий N-back, робоча пам'ять): клітинка 3×3 світиться щокроку;
 * натиснути «Збіг», якщо позиція та сама, що N кроків тому.
 *
 * Результат — частка влучень мінус частка хибних натискань, %. Звичайна «частка правильних
 * рішень» давала ≈70% тому, хто не натискає нічого, бо більшість кроків — не збіг. Тепер і
 * «нічого не натискати», і «натискати завжди» дають 0. Стара міра жила під id `nback`, нова —
 * `lastn`, щоб у рекордах і графіках не змішувались різні одиниці.
 */
export const LASTN_CELLS = 9;
export const LASTN_TRIALS = 20;
/** Збігів у кожній спробі порівну — інакше результати різних спроб не порівняти. */
export const LASTN_TARGETS = 6;

export function lastnSequence(
  rng: Rng,
  n: number,
  trials = LASTN_TRIALS,
  targets = LASTN_TARGETS,
): number[] {
  const isTarget = shuffle(
    rng,
    Array.from({ length: trials }, (_, i) => i < targets),
  );
  const seq: number[] = [];
  for (let i = 0; i < n + trials; i++) {
    const back = seq[i - n];
    if (back !== undefined && isTarget[i - n]) {
      seq.push(back);
      continue;
    }
    let cell = randInt(rng, 0, LASTN_CELLS - 1);
    // Нецільовий крок не має випадково збігтися.
    while (cell === back) cell = randInt(rng, 0, LASTN_CELLS - 1);
    seq.push(cell);
  }
  return seq;
}

export function isLastnTarget(seq: readonly number[], n: number, i: number): boolean {
  return i >= n && seq[i] === seq[i - n];
}

export interface LastnScore {
  hits: number;
  misses: number;
  falseAlarms: number;
  correctRejections: number;
  /** Частка влучень мінус частка хибних натискань, %, не менше 0. */
  score: number;
}

/** `pressed[i]` — чи натиснули «Збіг» на кроці i. Оцінюються кроки з i ≥ n. */
export function lastnScore(
  seq: readonly number[],
  n: number,
  pressed: readonly boolean[],
): LastnScore {
  let hits = 0;
  let misses = 0;
  let falseAlarms = 0;
  let correctRejections = 0;
  for (let i = n; i < seq.length; i++) {
    const target = isLastnTarget(seq, n, i);
    const p = Boolean(pressed[i]);
    if (target && p) hits++;
    else if (target) misses++;
    else if (p) falseAlarms++;
    else correctRejections++;
  }
  const rate = (part: number, rest: number) => (part + rest > 0 ? part / (part + rest) : 0);
  const score = Math.round(
    Math.max(0, rate(hits, misses) - rate(falseAlarms, correctRejections)) * 100,
  );
  return { hits, misses, falseAlarms, correctRejections, score };
}
