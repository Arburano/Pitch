export interface Pt {
  x: number;
  y: number;
}

/**
 * Гладка крива через точки — монотонна кубічна (Fritsch–Carlson), як у design/finance/dither.js:
 * не «перелітає» дані, тож наростаючий підсумок ніколи не йде вниз.
 */
export function smoothPath(pts: readonly Pt[]): string {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => Number(v.toFixed(2));
  const first = pts[0] as Pt;
  if (n === 1) return `M${f(first.x)},${f(first.y)}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    dx.push(b.x - a.x);
    slope.push(b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x));
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = slope[0] ?? 0;
  m[n - 1] = slope[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope[i - 1] ?? 0;
    const s1 = slope[i] ?? 0;
    m[i] = s0 * s1 <= 0 ? 0 : (s0 + s1) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    const s = slope[i] ?? 0;
    if (s === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = (m[i] ?? 0) / s;
    const b = (m[i + 1] ?? 0) / s;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * s;
      m[i + 1] = t * b * s;
    }
  }
  let d = `M${f(first.x)},${f(first.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p = pts[i] as Pt;
    const q = pts[i + 1] as Pt;
    const h = (dx[i] ?? 0) / 3;
    d += ` C${f(p.x + h)},${f(p.y + (m[i] ?? 0) * h)} ${f(q.x - h)},${f(q.y - (m[i + 1] ?? 0) * h)} ${f(q.x)},${f(q.y)}`;
  }
  return d;
}

/** «Гарна» верхня межа осі: 1; 1,5; 2; 2,5; 3; 4; 5; 6 або 8 × 10ⁿ не менше `max`. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * exp >= max) return k * exp;
  return 10 * exp;
}

/** Наростаючий підсумок по днях: [3, 0, 2] → [3, 3, 5]. */
export function cumulative(values: readonly number[]): number[] {
  let acc = 0;
  return values.map((v) => {
    acc += v;
    return acc;
  });
}

/** Суми витрат по днях місяця (індекс 0 — 1-ше число) з днів журналу. */
export function dailyTotals(
  days: readonly { date: string; totals: { expenseMinor: number; incomeMinor: number } }[],
  daysInMonth: number,
  kind: "expense" | "income" = "expense",
): number[] {
  const out = new Array<number>(daysInMonth).fill(0);
  for (const d of days) {
    const i = Number(d.date.slice(8)) - 1;
    if (i >= 0 && i < daysInMonth) {
      out[i] = (out[i] ?? 0) + (kind === "expense" ? d.totals.expenseMinor : d.totals.incomeMinor);
    }
  }
  return out;
}

/** Дуги кільця: початок і довжина кожного значення як частки кола від `total`. */
export function arcSegments(
  values: readonly number[],
  total: number,
): { start: number; length: number }[] {
  const denom = total > 0 ? total : 1;
  let start = 0;
  return values.map((v) => {
    const length = Math.max(0, Math.min(v / denom, 1 - start));
    const seg = { start, length };
    start += length;
    return seg;
  });
}

/** Межі осі Y: від нуля (з від'ємною частиною, якщо треба) або за даними з полями. */
export function yBounds(values: readonly number[], fromZero = true): [number, number] {
  if (!fromZero && values.length > 0) {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = Math.max(Math.abs(hi) / 100, (hi - lo) * 0.15, 1);
    return [lo - pad, hi + pad];
  }
  const max = niceMax(Math.max(1, ...values));
  const lowest = Math.min(0, ...values);
  return [lowest < 0 ? -niceMax(-lowest) : 0, max];
}
