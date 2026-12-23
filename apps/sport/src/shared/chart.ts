// Чиста геометрія графіків Sport (без React): гладка лінія як у Finance (монотонна кубічна
// Fritsch–Carlson — не «перелітає» дані), поділки осей, підписи осі X.

export interface Pt {
  x: number;
  y: number;
}

/** Гладка крива через точки; не виходить за межі сусідніх значень. */
export function smoothPath(pts: readonly Pt[]): string {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => Number(v.toFixed(2));
  const first = pts[0] as Pt;
  if (n === 1) return `M${f(first.x)},${f(first.y)}`;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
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
    const h = (q.x - p.x) / 3;
    d += ` C${f(p.x + h)},${f(p.y + (m[i] ?? 0) * h)} ${f(q.x - h)},${f(q.y - (m[i + 1] ?? 0) * h)} ${f(q.x)},${f(q.y)}`;
  }
  return d;
}

/** «Гарний» крок осі (1, 2, 2,5, 5 × 10ⁿ), не менший за `raw`. */
export function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw - 1e-9) ?? 10 * pow;
}

/**
 * Межі й поділки осі Y за даними (не від нуля): `count` проміжків рівного «гарного» кроку,
 * що покривають мінімум і максимум. Одне значення — ± крок навколо нього.
 */
export function axisTicks(values: readonly number[], count = 2): number[] {
  if (values.length === 0) return [0, 1];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (lo === hi) {
    const pad = Math.max(1, Math.abs(lo) * 0.05);
    lo -= pad;
    hi += pad;
  }
  let step = niceStep((hi - lo) / count);
  let start = Math.floor(lo / step) * step;
  // Крок, за якого всі значення вміщаються в `count` проміжків.
  while (start + step * count < hi - 1e-9) {
    step = niceStep(step * 1.01);
    start = Math.floor(lo / step) * step;
  }
  return Array.from({ length: count + 1 }, (_, i) => Number((start + i * step).toFixed(6)));
}

/** Поділки осі від нуля до ≥ max (стовпці). */
export function zeroTicks(max: number, count = 2): number[] {
  const step = niceStep(Math.max(max, 1e-9) / count);
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toFixed(6)));
}

/** Не більше `max` індексів для підписів осі X: перший, останній і рівномірно між ними. */
export function xTicks(count: number, max = 4): number[] {
  if (count <= 0) return [];
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const step = (count - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => Math.round(i * step));
}

/**
 * Підписи місяців: індекси точок, де починається новий місяць. Початок ряду (неповний місяць)
 * підписується, лише якщо до наступного місяця не менше `n / max` точок; далі — не частіше.
 */
export function monthStarts(dates: readonly string[], max = 5): number[] {
  const starts: number[] = [];
  dates.forEach((d, i) => {
    if (i === 0 || d.slice(0, 7) !== dates[i - 1]?.slice(0, 7)) starts.push(i);
  });
  const gap = Math.max(1, Math.ceil(dates.length / (max + 1)));
  if (starts.length > 1 && (starts[1] as number) - (starts[0] as number) < gap) starts.shift();
  const out: number[] = [];
  for (const i of starts) {
    const prev = out.at(-1);
    if (prev === undefined || i - prev >= gap) out.push(i);
  }
  return out;
}
