import type { IndexRecord } from "./record";
import { similarity } from "./vector";

/**
 * Пороги з першого заміру (8 скриншотів, 2026-12-30): копія після стиснення чи обрізання — dHash
 * до 13 бітів і схожість від 0.86; різні знімки — dHash від 19 бітів, але схожість аж до 0.87.
 * Тому самої моделі мало. На справжніх фото пороги треба перевірити.
 */
export const NEAR_BITS = 14;
export const NEAR_SIMILARITY = 0.85;
export const SERIES_SIMILARITY = 0.93;
export const SERIES_GAP_MS = 10 * 60_000;

export type GroupType = "exact" | "copy" | "series";

export interface DuplicateGroup {
  type: GroupType;
  /** Перший — той, що пропонується лишити. */
  paths: string[];
}

/** dHash із сірого зображення 9×8: чи кожен піксель темніший за сусіда праворуч. */
export function dhash(gray: ArrayLike<number>): string {
  let hex = "";
  let nibble = 0;
  for (let i = 0; i < 64; i++) {
    const at = Math.floor(i / 8) * 9 + (i % 8);
    nibble = (nibble << 1) | ((gray[at] ?? 0) < (gray[at + 1] ?? 0) ? 1 : 0);
    if (i % 4 === 3) {
      hex += nibble.toString(16);
      nibble = 0;
    }
  }
  return hex;
}

export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let bits = 0;
  for (let i = 0; i < a.length; i++) {
    let x = Number.parseInt(a.charAt(i), 16) ^ Number.parseInt(b.charAt(i), 16);
    for (; x; x >>= 1) bits += x & 1;
  }
  return bits;
}

/** Найкращий: більше пікселів, далі більший файл, далі старіший (найімовірніше оригінал). */
export function bestFirst(records: readonly IndexRecord[]): IndexRecord[] {
  const pixels = (r: IndexRecord) => (r.width ?? 0) * (r.height ?? 0);
  return [...records].sort(
    (a, b) =>
      pixels(b) - pixels(a) ||
      b.size - a.size ||
      a.modified - b.modified ||
      a.path.localeCompare(b.path),
  );
}

/** Майже однотонна картинка дає порожній відбиток: за ним копію не визначити. */
const structured = (hash: string) => {
  const bits = hamming(hash, "0".repeat(hash.length));
  return bits >= 4 && bits <= hash.length * 4 - 4;
};

function relation(a: IndexRecord, b: IndexRecord): GroupType | null {
  if (a.kind !== b.kind || a.model !== b.model) return null;
  const va = a.vectors[0];
  const vb = b.vectors[0];
  if (!va || !vb) return null;
  const s = similarity(va, vb);
  if (
    a.phash &&
    b.phash &&
    structured(a.phash) &&
    s >= NEAR_SIMILARITY &&
    hamming(a.phash, b.phash) <= NEAR_BITS
  )
    return "copy";
  if (a.kind === "photo" && a.taken !== undefined && b.taken !== undefined)
    if (s >= SERIES_SIMILARITY && Math.abs(a.taken - b.taken) <= SERIES_GAP_MS) return "series";
  return null;
}

/**
 * Однакові байти → копії → серії кадрів. Файл потрапляє лише в одну групу. Кожен член групи
 * порівнюється з найкращим, а не з сусідом: ланцюжок «схожий на схожий» не склеює різне.
 */
export function duplicateGroups(records: readonly IndexRecord[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const taken = new Set<string>();

  const byHash = new Map<string, IndexRecord[]>();
  for (const r of records) {
    if (!r.sha256) continue;
    const key = `${r.size}:${r.sha256}`;
    byHash.set(key, [...(byHash.get(key) ?? []), r]);
  }
  for (const same of byHash.values()) {
    if (same.length < 2) continue;
    const sorted = bestFirst(same);
    groups.push({ type: "exact", paths: sorted.map((r) => r.path) });
    for (const r of sorted.slice(1)) taken.add(r.path);
  }

  const rest = bestFirst(records.filter((r) => !taken.has(r.path) && r.vectors.length > 0));
  for (const head of rest) {
    if (taken.has(head.path)) continue;
    for (const type of ["copy", "series"] as const) {
      const members = rest.filter(
        (r) => r !== head && !taken.has(r.path) && relation(head, r) === type,
      );
      if (members.length === 0) continue;
      groups.push({ type, paths: [head.path, ...members.map((r) => r.path)] });
      for (const r of members) taken.add(r.path);
      taken.add(head.path);
    }
  }
  return groups;
}
