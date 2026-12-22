import {
  bestScore,
  EXERCISES,
  type ExerciseId,
  findExercise,
  isRecord,
  type LastAttempt,
  nextLevel,
} from "@study/core";
import { createRepository, schema } from "@study/db";
import { getLocalStore } from "../../shared/data/localStore";
import { activityLogged } from "../../shared/sync/useAutoSync";

export interface GameResult {
  score: number;
  level?: number;
  mistakes: number;
  durationMs: number;
}

export interface ExerciseStats {
  best?: number;
  last?: LastAttempt;
  attempts: number;
  /** Стартовий рівень наступної спроби (адаптивна складність). */
  nextLevel: number;
}

export type StatsMap = Record<ExerciseId, ExerciseStats>;

async function repos() {
  const store = await getLocalStore();
  return {
    attempts: createRepository(store, schema.trainingAttempt),
    activity: createRepository(store, schema.activityLog),
  };
}

export async function loadStats(): Promise<StatsMap> {
  const { attempts } = await repos();
  const rows = (await attempts.list()).sort((a, b) => a.at - b.at);
  const out = {} as StatsMap;
  for (const info of EXERCISES) {
    const own = rows.filter((r) => r.exercise === info.id);
    const scores = own.map((r) => r.score);
    const lastRow = own.at(-1);
    const last = lastRow ? { score: lastRow.score, level: lastRow.level } : undefined;
    out[info.id] = {
      best: bestScore(info, scores),
      last,
      attempts: scores.length,
      nextLevel: nextLevel(info.id, last),
    };
  }
  return out;
}

/** Зберегти спробу (append-only) і хвилини в журнал активності. Повертає, чи це рекорд. */
export async function saveResult(exercise: ExerciseId, result: GameResult): Promise<boolean> {
  const info = findExercise(exercise);
  if (!info) throw new Error(`Unknown exercise ${exercise}`);
  const { attempts, activity } = await repos();
  const previous = (await attempts.list())
    .filter((r) => r.exercise === exercise)
    .map((r) => r.score);
  const at = Date.now();
  await attempts.insert({
    exercise,
    score: result.score,
    level: result.level ?? null,
    mistakes: result.mistakes,
    durationMs: result.durationMs,
    at,
  });
  await activity.insert({
    kind: "training",
    minutes: Math.round((result.durationMs / 60_000) * 100) / 100,
    refId: exercise,
    at,
  });
  activityLogged();
  return isRecord(info, result.score, previous);
}
