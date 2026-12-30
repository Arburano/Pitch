/**
 * Вектор у сховищі: перші `DIMS` чисел (Matryoshka — модель це дозволяє), нормовані й стиснуті в
 * int8. 100 000 файлів ≈ 25 МБ, повний перебір лишається миттєвим, окрема векторна база не потрібна.
 */
export const DIMS = 256;

export function packVector(full: ArrayLike<number>, dims = DIMS): Int8Array {
  const size = Math.min(dims, full.length);
  let norm = 0;
  for (let i = 0; i < size; i++) norm += (full[i] ?? 0) ** 2;
  const scale = norm > 0 ? 127 / Math.sqrt(norm) : 0;
  const out = new Int8Array(size);
  for (let i = 0; i < size; i++) out[i] = Math.round((full[i] ?? 0) * scale);
  return out;
}

/** Косинусна схожість двох стиснутих векторів; різна довжина — різні моделі, тобто 0. */
export function similarity(a: Int8Array, b: Int8Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
