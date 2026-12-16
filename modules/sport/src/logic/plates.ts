// Калькулятор дисків: жадібно від найбільшого диска на бік; недосяжна вага → найближча
// нижча, яку дає той самий жадібний набір, з причиною. Рахується в сотих частках одиниці
// налаштувань (кг або lb), щоб фунтові диски складались точно; вхід і вихід — цілі грами.

import { fromCentiUnits, toCentiUnits, type WeightUnit } from "./units";

export interface Plate {
  /** Вага одного диска, г. */
  weightG: number;
  /** Пар дисків у залі (один на кожен бік); null — без обмеження. */
  pairs?: number | null;
  /** false — диска немає в цьому залі. */
  enabled?: boolean;
}

export type PlateReason =
  /** Ціль ≤ гриф: чіпляти нічого, показуємо гриф. */
  | "below_bar"
  /** Ціль не складається з наявних дисків — показано найближчу нижчу. */
  | "rounded_down";

export interface PlateResult {
  targetG: number;
  barG: number;
  /** Вага, яку справді дає набір, г. */
  achievedG: number;
  /** Диски на один бік від найважчого, г. */
  perSide: number[];
  exact: boolean;
  reason: PlateReason | null;
}

/** Типові диски й гриф (г). Фунтові — точні значення 45/35/25/10/5/2,5 lb. */
export const DEFAULT_BAR_G: Record<WeightUnit, number> = { kg: 20_000, lb: 20_412 };
export const DEFAULT_PLATES_G: Record<WeightUnit, number[]> = {
  kg: [25_000, 20_000, 15_000, 10_000, 5_000, 2_500, 1_250],
  lb: [20_412, 15_876, 11_340, 4_536, 2_268, 1_134],
};

/**
 * Скільки дисків на кожен бік, щоб на штанзі було `targetG`.
 * Жадібний набір не завжди знаходить точну вагу при обмеженій кількості дисків — тоді
 * повертається нижча вага з `reason: "rounded_down"` (вимога PLAN.md: жадібно, найближча нижча).
 */
export function calcPlates(
  targetG: number,
  barG: number,
  plates: readonly Plate[],
  unit: WeightUnit = "kg",
): PlateResult {
  const bar = toCentiUnits(barG, unit);
  const target = toCentiUnits(targetG, unit);
  if (target <= bar) {
    return {
      targetG,
      barG,
      achievedG: barG,
      perSide: [],
      exact: target === bar,
      reason: target === bar ? null : "below_bar",
    };
  }
  const available = plates
    .filter((p) => p.enabled !== false && p.weightG > 0 && (p.pairs ?? 1) > 0)
    .map((p) => ({ weightG: p.weightG, c: toCentiUnits(p.weightG, unit), left: p.pairs ?? null }))
    .sort((a, b) => b.c - a.c);
  // Ціль на бік; непарний залишок (1 сота) не складається дисками — сторони рівні.
  let remain = Math.floor((target - bar) / 2);
  const perSide: number[] = [];
  let side = 0;
  for (const p of available) {
    while (p.c <= remain && (p.left === null || p.left > 0)) {
      perSide.push(p.weightG);
      side += p.c;
      remain -= p.c;
      if (p.left !== null) p.left--;
    }
  }
  const achieved = bar + side * 2;
  const exact = achieved === target;
  return {
    targetG,
    barG,
    achievedG: exact ? targetG : fromCentiUnits(achieved, unit),
    perSide,
    exact,
    reason: exact ? null : "rounded_down",
  };
}

/** Найменший крок ваги штанги (пара найлегших дисків), г; null — дисків немає. */
export function smallestStepG(plates: readonly Plate[]): number | null {
  const ws = plates.filter((p) => p.enabled !== false && p.weightG > 0).map((p) => p.weightG);
  return ws.length === 0 ? null : Math.min(...ws) * 2;
}
