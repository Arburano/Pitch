// Оцінка 1ПМ (e1RM). docs/sport/PLAN.md «Розрахунки»: Еплі з поправкою на RIR (типово) або
// Бжицкі; лише для `reps + RIR ≤ 12`. Результат — цілі грами (округлення до найближчого грама).

export type E1rmFormula = "epley" | "brzycki";

/** Найбільше `reps + RIR`, для якого e1RM ще рахується. */
export const E1RM_MAX_REPS = 12;

/** Ефективні повтори: `reps + RIR` (RIR не записано — 0). null — e1RM не рахується. */
export function effectiveReps(reps: number | null | undefined, rir?: number | null): number | null {
  if (reps === null || reps === undefined || !Number.isInteger(reps) || reps < 1) return null;
  const r = reps + Math.max(0, rir ?? 0);
  return r > E1RM_MAX_REPS ? null : r;
}

/** Множник «e1RM ÷ вага» для `r` ефективних повторів (1 ≤ r ≤ 12). */
export function e1rmFactor(r: number, formula: E1rmFormula = "epley"): number {
  if (r <= 1) return 1;
  return formula === "epley" ? 1 + r / 30 : 36 / (37 - r);
}

/**
 * e1RM підходу в грамах. null — немає ваги, повторів або `reps + RIR > 12`.
 * Еплі: `w × (1 + (reps + RIR) / 30)`; Бжицкі: `w × 36 / (37 − (reps + RIR))`; `reps + RIR = 1` → `w`.
 */
export function e1rm(
  loadG: number | null | undefined,
  reps: number | null | undefined,
  rir?: number | null,
  formula: E1rmFormula = "epley",
): number | null {
  if (loadG === null || loadG === undefined || loadG <= 0) return null;
  const r = effectiveReps(reps, rir);
  if (r === null) return null;
  return Math.round(loadG * e1rmFactor(r, formula));
}

/**
 * Обернена формула: вага (г), з якою підхід на `reps` повторів лишить `rir` у запасі.
 * null — ціль поза межею 12 ефективних повторів.
 */
export function loadForTarget(
  e1rmG: number,
  reps: number,
  rir = 0,
  formula: E1rmFormula = "epley",
): number | null {
  const r = effectiveReps(reps, rir);
  if (r === null || e1rmG <= 0) return null;
  return Math.round(e1rmG / e1rmFactor(r, formula));
}
