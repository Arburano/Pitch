/** Каталог тренувань. Нова вправа — сюди + компонент у features/training + рядки i18n. */
export type Skill = "attention" | "memory" | "logic" | "speed" | "flexibility";
export const SKILLS: readonly Skill[] = ["attention", "memory", "logic", "speed", "flexibility"];

export type ExerciseId =
  | "schulte"
  | "differences"
  | "corsi"
  | "lastn"
  | "series"
  | "matrix"
  | "sprint"
  | "arrows"
  | "search"
  | "backward"
  | "compare"
  | "switch";

export interface ExerciseInfo {
  id: ExerciseId;
  skill: Skill;
  /** Чи кращий більший результат (span, правильні) чи менший (секунди). */
  better: "higher" | "lower";
  unit: "seconds" | "span" | "correct" | "percent";
  /**
   * Чи залежить результат від рівня складності: тоді рекорди рахуються окремо для кожного
   * рівня (100% на найлегшому не б'є 84% на найважчому). У Корсі результат — сама довжина.
   */
  levelled: boolean;
}

export const EXERCISES: readonly ExerciseInfo[] = [
  { id: "schulte", skill: "attention", better: "lower", unit: "seconds", levelled: false },
  { id: "differences", skill: "attention", better: "lower", unit: "seconds", levelled: true },
  { id: "arrows", skill: "attention", better: "higher", unit: "percent", levelled: true },
  { id: "search", skill: "attention", better: "lower", unit: "seconds", levelled: true },
  { id: "corsi", skill: "memory", better: "higher", unit: "span", levelled: false },
  { id: "lastn", skill: "memory", better: "higher", unit: "percent", levelled: true },
  { id: "backward", skill: "memory", better: "higher", unit: "span", levelled: false },
  { id: "series", skill: "logic", better: "higher", unit: "correct", levelled: true },
  { id: "matrix", skill: "logic", better: "higher", unit: "correct", levelled: true },
  { id: "sprint", skill: "speed", better: "higher", unit: "correct", levelled: true },
  { id: "compare", skill: "speed", better: "higher", unit: "correct", levelled: true },
  { id: "switch", skill: "flexibility", better: "higher", unit: "percent", levelled: true },
];

export function findExercise(id: string): ExerciseInfo | undefined {
  return EXERCISES.find((e) => e.id === id);
}

export interface LevelledScore {
  score: number;
  level: number | null;
}

/** Рекорд: для вправ із рівнями — серед спроб цього ж рівня. */
export function bestScore(
  info: ExerciseInfo,
  attempts: readonly LevelledScore[],
  level: number | null,
): number | undefined {
  const scores = attempts.filter((a) => !info.levelled || a.level === level).map((a) => a.score);
  if (scores.length === 0) return undefined;
  return info.better === "higher" ? Math.max(...scores) : Math.min(...scores);
}

/** Чи нова спроба — особистий рекорд свого рівня. Перша спроба рівня рекордом не вважається. */
export function isRecord(
  info: ExerciseInfo,
  attempt: LevelledScore,
  previous: readonly LevelledScore[],
): boolean {
  const best = bestScore(info, previous, attempt.level);
  if (best === undefined) return false;
  return info.better === "higher" ? attempt.score > best : attempt.score < best;
}

export function exercisesOf(skill: Skill): ExerciseInfo[] {
  return EXERCISES.filter((e) => e.skill === skill);
}
