/** Суми за категоріями (базова валюта) зі списку операцій, від більшої до меншої. */
export function byCategory(
  items: readonly { categoryId: string | null; baseAmountMinor: number }[],
): { categoryId: string | null; totalMinor: number; count: number }[] {
  const map = new Map<string | null, { totalMinor: number; count: number }>();
  for (const it of items) {
    const cur = map.get(it.categoryId) ?? { totalMinor: 0, count: 0 };
    cur.totalMinor += it.baseAmountMinor;
    cur.count += 1;
    map.set(it.categoryId, cur);
  }
  return [...map.entries()]
    .map(([categoryId, v]) => ({ categoryId, ...v }))
    .sort(
      (a, b) =>
        b.totalMinor - a.totalMinor || String(a.categoryId).localeCompare(String(b.categoryId)),
    );
}

/** Частка у відсотках, ціле (для ширини смуги). */
export const sharePct = (part: number, total: number) =>
  total <= 0 ? 0 : Math.round((part * 100) / total);
