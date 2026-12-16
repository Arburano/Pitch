// Спільні типи підходів для чистої логіки (без БД): рекорди, обсяг, прогресія, мʼязи.

export type SetKind = "warmup" | "work" | "drop" | "amrap";

export interface SetLike {
  id: string;
  workoutId: string;
  exerciseKey: string;
  kind: SetKind;
  loadG: number | null;
  reps: number | null;
  rir?: number | null;
  /** Вага тіла на момент підходу, г (вправи з вагою тіла): додається до `loadG`. */
  bodyweightG?: number | null;
  /** Мс UTC; порядок підходів у часі (рекорди рахуються хронологічно). */
  completedAt: number | null;
  ord?: number;
}

/** Робочий підхід — той, що рахується в рекорди, обсяг і мʼязи: `work` і `amrap`. */
export const isWorkSet = (s: Pick<SetLike, "kind">) => s.kind === "work" || s.kind === "amrap";

/** Ефективна вага підходу: вага снаряда + вага тіла (якщо записана). */
export function effectiveLoadG(s: Pick<SetLike, "loadG" | "bodyweightG">): number | null {
  if (s.loadG === null && (s.bodyweightG === null || s.bodyweightG === undefined)) return null;
  return (s.loadG ?? 0) + (s.bodyweightG ?? 0);
}

/** Обсяг підходу, г·повт.: ефективна вага × повтори (ціле). */
export function setVolume(s: SetLike): number {
  const w = effectiveLoadG(s);
  return w !== null && s.reps ? w * s.reps : 0;
}

/** Обсяг набору підходів: Σ вага × повтори лише робочих підходів (розминки й дропи — ні). */
export function sessionVolume(sets: readonly SetLike[]): number {
  let total = 0;
  for (const s of sets) if (isWorkSet(s)) total += setVolume(s);
  return total;
}

/** Хронологічний порядок: completedAt, потім ord, потім id (стабільно між пристроями). */
export function chronological<T extends SetLike>(sets: readonly T[]): T[] {
  return [...sets].sort(
    (a, b) =>
      (a.completedAt ?? 0) - (b.completedAt ?? 0) ||
      (a.ord ?? 0) - (b.ord ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
