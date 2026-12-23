import { pick, type Rng, randInt, shuffle } from "./random";

/** Вправи з потоком коротких завдань: «Стрілки», «Зміна правил», «Порівняння», «Пошук». */

// ── Стрілки (увага): куди дивиться середня, хоч сусідні можуть збивати ──────
export const ARROWS_TRIALS = 40;
export interface ArrowsTrial {
  right: boolean;
  /** Сусідні стрілки дивляться туди ж. */
  same: boolean;
}

export function arrowsTrials(rng: Rng, count = ARROWS_TRIALS): ArrowsTrial[] {
  // Порівну всіх чотирьох поєднань, щоб «завжди вправо» давало рівно половину.
  return shuffle(
    rng,
    Array.from({ length: count }, (_, i) => ({ right: i % 2 === 0, same: i % 4 < 2 })),
  );
}

/** Скільки мс є на відповідь: рівень 1 — 1,6 с, рівень 10 — 0,61 с. */
export const arrowsDeadline = (level: number) => 1600 - 110 * (level - 1);

// ── Зміна правил (гнучкість): парність чи величина, правило стрибає ─────────
export const SWITCH_TRIALS = 36;
export interface SwitchTrial {
  digit: number;
  rule: "parity" | "size";
  /** Права кнопка: «парне» або «більше 5». */
  right: boolean;
}

export function switchTrials(rng: Rng, count = SWITCH_TRIALS): SwitchTrial[] {
  const changes = shuffle(
    rng,
    Array.from({ length: count }, (_, i) => i % 2 === 0),
  );
  let rule: SwitchTrial["rule"] = rng() < 0.5 ? "parity" : "size";
  let last = 0;
  return changes.map((change) => {
    if (change) rule = rule === "parity" ? "size" : "parity";
    let digit = last;
    while (digit === last || digit === 5) digit = randInt(rng, 1, 9);
    last = digit;
    return { digit, rule, right: rule === "parity" ? digit % 2 === 0 : digit > 5 };
  });
}

/** Рівень 1 — 3,2 с на відповідь, рівень 10 — 1,2 с. */
export const switchDeadline = (level: number) => 3200 - 220 * (level - 1);

// ── Порівняння (швидкість): два рядки символів, однакові чи ні ──────────────
export const COMPARE_SECONDS = 60;
const COMPARE_CHARS = [..."БГДЖЗКЛМПРТФЦЧШЯ2345679"];
export interface CompareTrial {
  top: string;
  bottom: string;
  same: boolean;
}

export function compareTrial(rng: Rng, level: number): CompareTrial {
  const chars = Array.from({ length: level + 2 }, () => pick(rng, COMPARE_CHARS));
  const same = rng() < 0.5;
  const other = [...chars];
  if (!same) {
    const at = randInt(rng, 0, other.length - 1);
    while (other[at] === chars[at]) other[at] = pick(rng, COMPARE_CHARS);
  }
  return { top: chars.join(""), bottom: other.join(""), same };
}

// ── Пошук (увага): одна фігура не така, як решта ───────────────────────────
export const SEARCH_ROUNDS = 12;
export interface SearchRound {
  size: number;
  target: number;
  /** Поворот кожної фігури, чверті оберту. */
  turns: number[];
}

export function searchRound(rng: Rng, level: number): SearchRound {
  const size = level + 2;
  return {
    size,
    target: randInt(rng, 0, size * size - 1),
    turns: Array.from({ length: size * size }, () => randInt(rng, 0, 3)),
  };
}

/** Частка правильних, %. */
export const percent = (correct: number, total: number) =>
  total > 0 ? Math.round((correct / total) * 100) : 0;
