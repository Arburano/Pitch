import { similarity } from "./vector";

export interface Scored {
  id: string;
  score: number;
}

/** Найближчі за змістом; у кількох шматків одного запису рахується найкращий. */
export function nearest(
  query: Int8Array,
  items: Iterable<{ id: string; vectors: readonly Int8Array[] }>,
  limit = 50,
): Scored[] {
  const out: Scored[] = [];
  for (const { id, vectors } of items) {
    if (vectors.length === 0) continue;
    out.push({ id, score: Math.max(...vectors.map((v) => similarity(query, v))) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Reciprocal Rank Fusion: зливає пошук за словами й за змістом лише за місцями у списках. */
export function fuse(lists: readonly (readonly string[])[], limit = 50, k = 60): Scored[] {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, rank) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    });
  return [...scores]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
