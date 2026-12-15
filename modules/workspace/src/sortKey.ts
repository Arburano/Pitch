/**
 * Дробові ключі ручного порядку (`sort_key`): рядки з цифр і малих латинських літер (base36),
 * що порівнюються і звичайним `<`, і `localeCompare` однаково. Ключ між двома сусідами
 * знаходиться без переписування інших рядків; `""` — найменший («ще не впорядковано»).
 * Ключ ніколи не закінчується на `0`, інакше між ним і його продовженням немає місця.
 */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Ключ довший за це — час перерозподілити ключі всіх сусідів (rebalance). */
export const MAX_SORT_KEY = 24;

/** Чинний ключ: base36, не закінчується на `0`. Порожній — лише як нижня межа. */
export const isSortKey = (k: string) => /^[0-9a-z]*[1-9a-z]$/.test(k);

function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? "0") === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = a ? DIGITS.indexOf(a[0] as string) : 0;
  const db = b !== null ? DIGITS.indexOf(b[0] as string) : DIGITS.length;
  if (db - da > 1) return DIGITS[Math.round((da + db) / 2)] as string;
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS[da] + midpoint(a.slice(1), null);
}

/**
 * Ключ строго між `a` (нижня межа, `""` — початок) і `b` (`null` — кінець).
 * `null`, якщо межі нечинні або не впорядковані (тоді потрібен перерозподіл).
 */
export function keyBetween(a: string, b: string | null): string | null {
  if (a !== "" && !isSortKey(a)) return null;
  if (b !== null && (!isSortKey(b) || a >= b)) return null;
  return midpoint(a, b);
}

/** `n` рівномірно розставлених ключів однакової довжини (перерозподіл). */
export function spreadKeys(n: number): string[] {
  if (n <= 0) return [];
  let len = 1;
  while (DIGITS.length ** len < 2 * (n + 1)) len++;
  const step = Math.floor(DIGITS.length ** len / (n + 1));
  return Array.from({ length: n }, (_, i) => {
    let v = (i + 1) * step;
    if (v % DIGITS.length === 0) v += 1;
    return v.toString(36).padStart(len, "0");
  });
}
