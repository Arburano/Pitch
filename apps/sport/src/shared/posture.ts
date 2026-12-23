// Власна постава: дуги хребта зі знімка й сутулість. Дані про здоров'я — лише на цьому пристрої:
// не в базі, не в синхронізації, не в агента (docs/adr/0005).

import type { Curve, Posture } from "@study/body3d";
import { useSyncExternalStore } from "react";

export type { Curve, Posture };

const KEY = "sport.posture";
/** Хребці, між якими лікар міряє дугу, згори вниз. */
export const VERTEBRAE: readonly string[] = [
  ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `L${i + 1}`),
];
export const MIN_DEG = 5;
export const MAX_DEG = 100;

/** Приклад, поки своїх цифр немає (екран так і підписує). */
export const EXAMPLE: Posture = {
  curves: [
    { from: "T5", to: "T11", deg: 36, side: "r" },
    { from: "T11", to: "L4", deg: 28, side: "l" },
  ],
  kyphosis: 14,
  headForward: 12,
};

export type Slouch = "none" | "some" | "strong";
const SLOUCH: Record<Slouch, Pick<Posture, "kyphosis" | "headForward">> = {
  none: { kyphosis: 0, headForward: 0 },
  some: { kyphosis: 14, headForward: 12 },
  strong: { kyphosis: 26, headForward: 22 },
};
export const withSlouch = (curves: Curve[], s: Slouch): Posture => ({ curves, ...SLOUCH[s] });
export const slouchOf = (p: Posture): Slouch => {
  const k = p.kyphosis ?? 0;
  return k >= 20 ? "strong" : k > 0 ? "some" : "none";
};

const at = (v: string) => VERTEBRAE.indexOf(v);

/** Чому дуги не можна намалювати: верх не вище низу або дуги накладаються. */
export function curvesProblem(curves: readonly Curve[]): "order" | "overlap" | null {
  if (curves.some((c) => at(c.from) < 0 || at(c.to) - at(c.from) < 2)) return "order";
  const sorted = [...curves].sort((a, b) => at(a.from) - at(b.from));
  return sorted.some((c, i) => {
    const prev = sorted[i - 1];
    return prev ? at(c.from) < at(prev.to) : false;
  })
    ? "overlap"
    : null;
}

/** Хребець на вершині дуги. */
export const apexOf = (c: Curve): string =>
  VERTEBRAE[Math.ceil((at(c.from) + at(c.to)) / 2)] ?? c.from;

/** Відділ за вершиною дуги: грудна, грудопоперекова (T12–L1), поперекова. */
export function regionOf(c: Curve): "thoracic" | "junction" | "lumbar" {
  const apex = apexOf(c);
  if (apex === "T12" || apex === "L1") return "junction";
  return apex.startsWith("T") ? "thoracic" : "lumbar";
}

export function parsePosture(raw: string | null): Posture | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Posture> | null;
    if (!v || !Array.isArray(v.curves)) return null;
    const curves = v.curves.filter(
      (c) =>
        c &&
        (c.side === "l" || c.side === "r") &&
        Number.isFinite(c.deg) &&
        c.deg >= MIN_DEG &&
        c.deg <= MAX_DEG,
    );
    if (curvesProblem(curves)) return null;
    const n = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 40 ? x : 0);
    return { curves, kyphosis: n(v.kyphosis), headForward: n(v.headForward) };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
export function savePosture(p: Posture | null) {
  if (p) globalThis.localStorage?.setItem(KEY, JSON.stringify(p));
  else globalThis.localStorage?.removeItem(KEY);
  for (const l of listeners) l();
}

let lastRaw: string | null = null;
let lastValue: Posture | null = null;
function snapshot(): Posture | null {
  const raw = globalThis.localStorage?.getItem(KEY) ?? null;
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastValue = parsePosture(raw);
  }
  return lastValue;
}

/** Своя постава або null, якщо її ще не вписано. */
export const useOwnPosture = (): Posture | null =>
  useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, snapshot);
