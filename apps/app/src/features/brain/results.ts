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
  /** Рекорд на рівні наступної спроби (`nextLevel`); для вправ без рівнів — загальний. */
  best?: number;
  last?: LastAttempt;
  lastAt?: number;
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
    const lastRow = own.at(-1);
    const last = lastRow ? { score: lastRow.score, level: lastRow.level } : undefined;
    const level = nextLevel(info.id, last);
    out[info.id] = {
      best: bestScore(info, own, level),
      last,
      lastAt: lastRow?.at,
      attempts: own.length,
      nextLevel: level,
    };
  }
  return out;
}

/** Зберегти спробу (append-only) і хвилини в журнал активності. Повертає, чи це рекорд. */
export async function saveResult(exercise: ExerciseId, result: GameResult): Promise<boolean> {
  const info = findExercise(exercise);
  if (!info) throw new Error(`Unknown exercise ${exercise}`);
  const { attempts, activity } = await repos();
  const previous = (await attempts.list()).filter((r) => r.exercise === exercise);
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
  return isRecord(info, { score: result.score, level: result.level ?? null }, previous);
}
