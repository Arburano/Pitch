// Одиниці ваги. Зберігаємо лише цілі грами (`load_g`); кг і lb — відображення.
// Округлення: перетворення в грами — до найближчого цілого грама (половина — від нуля),
// назад у кг/lb — до `decimals` знаків (типово 2).

export type WeightUnit = "kg" | "lb";

/** Точне визначення фунта: 1 lb = 0,453 592 37 кг. */
export const GRAMS_PER_LB = 453.59237;
export const GRAMS_PER_KG = 1000;

const gramsPer = (unit: WeightUnit) => (unit === "kg" ? GRAMS_PER_KG : GRAMS_PER_LB);

/** Округлення до цілого з половиною від нуля (Math.round тягне −0,5 до нуля). */
export function roundHalfAway(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** Вага в `unit` → цілі грами. 225 lb → 102 058 г. */
export function toGrams(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value)) throw new RangeError(`Bad weight ${value}`);
  return roundHalfAway(value * gramsPer(unit));
}

/** Цілі грами → вага в `unit`, округлена до `decimals` знаків. 102 058 г → 225 lb. */
export function fromGrams(grams: number, unit: WeightUnit, decimals = 2): number {
  const f = 10 ** decimals;
  const v = roundHalfAway((grams / gramsPer(unit)) * f) / f;
  return Object.is(v, -0) ? 0 : v;
}

/** Перерахунок між одиницями через грами (результат — у цільових одиницях). */
export function convertWeight(value: number, from: WeightUnit, to: WeightUnit, decimals = 2) {
  return fromGrams(toGrams(value, from), to, decimals);
}

/**
 * Ціле значення в сотих частках одиниці (кг → 10 г, lb → ~4,5 г) — спільна цілочислова
 * шкала калькулятора дисків, щоб 45-фунтові диски давали рівно 225 lb, а не 102 060 г.
 */
export function toCentiUnits(grams: number, unit: WeightUnit): number {
  return roundHalfAway((grams / gramsPer(unit)) * 100);
}

export function fromCentiUnits(centi: number, unit: WeightUnit): number {
  return roundHalfAway((centi / 100) * gramsPer(unit));
}

/** Округлення ваги вниз до кроку (цілі грами); крок ≤ 0 — без змін. */
export function roundDownToStep(grams: number, stepG: number): number {
  if (stepG <= 0) return grams;
  return Math.floor(grams / stepG) * stepG;
}

/** Округлення ваги до найближчого кроку (половина — вгору). */
export function roundToStep(grams: number, stepG: number): number {
  if (stepG <= 0) return grams;
  return Math.floor(grams / stepG + 0.5) * stepG;
}
