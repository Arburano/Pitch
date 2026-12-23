import { levelShare } from "./adaptive";
import { EXERCISES, type ExerciseId, SKILLS, type Skill } from "./exercises";
import { createRng } from "./random";
import { startOfDay } from "./stats";

export const SESSION_LENGTH = 4;
/** Після стількох днів без сфери вона вже «чекає найдовше». */
const WAIT_CAP = 7;

export interface PastAttempt {
  exercise: string;
  score: number;
  level: number | null;
  at: number;
}

export interface SessionStep {
  id: ExerciseId;
  done: boolean;
}

/**
 * Сесія дня: чотири вправи з чотирьох різних сфер. Частіше трапляються ті, що давно не
 * траплялися, і ті, де нижчий рівень. Рахується лише зі спроб до сьогодні, тому протягом
 * дня план не змінюється, а сьогоднішні спроби лише позначають пройдене.
 */
export function sessionPlan(attempts: readonly PastAttempt[], now: number): SessionStep[] {
  const today = startOfDay(now);
  const past = attempts.filter((a) => a.at < today);
  const rng = createRng(Math.floor(today / 1000));
  const exercises = EXERCISES.map((e) => {
    const last = past
      .filter((a) => a.exercise === e.id)
      .reduce<PastAttempt | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined);
    return {
      id: e.id,
      skill: e.skill,
      wait: last ? Math.min(WAIT_CAP, (today - last.at) / 86_400_000) : WAIT_CAP,
      level: levelShare(e.id, last),
      tie: rng(),
    };
  });
  const need = (skill: Skill) => {
    const own = exercises.filter((e) => e.skill === skill);
    const level = own.reduce((s, e) => s + e.level, 0) / own.length;
    return Math.min(...own.map((e) => e.wait)) + (1 - level) * 4;
  };
  return SKILLS.map((skill) => ({ skill, need: need(skill), tie: rng() }))
    .sort((a, b) => b.need - a.need || a.tie - b.tie)
    .slice(0, SESSION_LENGTH)
    .flatMap(({ skill }) => {
      const next = exercises
        .filter((e) => e.skill === skill)
        .sort((a, b) => b.wait - a.wait || a.tie - b.tie)[0];
      return next
        ? [{ id: next.id, done: attempts.some((a) => a.at >= today && a.exercise === next.id) }]
        : [];
    });
}
