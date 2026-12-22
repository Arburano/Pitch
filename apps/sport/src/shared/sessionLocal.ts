// Локальний стан сесії поверх бази (переживає перезавантаження): додані підходи й вправи,
// заміни, а для комплексів «Тіла» — скільки підходів і повторів робити.

export interface Extras {
  /** Додані користувачем робочі підходи. */
  work: number;
  /** Додані дроп-сети. */
  drop: number;
}

export interface SessionLocal {
  extras: Record<string, Extras>;
  added: string[];
  swaps: Record<string, string>;
  targets: Record<string, { sets: number; reps: number }>;
}

const EMPTY: SessionLocal = { extras: {}, added: [], swaps: {}, targets: {} };
const key = (workoutId: string) => `sport.session.${workoutId}`;

export function readSession(workoutId: string): SessionLocal {
  try {
    const raw = globalThis.localStorage?.getItem(key(workoutId));
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<SessionLocal>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function writeSession(workoutId: string, v: Partial<SessionLocal>) {
  globalThis.localStorage?.setItem(key(workoutId), JSON.stringify({ ...EMPTY, ...v }));
}

export function clearSession(workoutId: string) {
  globalThis.localStorage?.removeItem(key(workoutId));
}
