import {
  type BenchmarkId,
  type BenchmarkRun,
  type BenchmarkScore,
  benchmarkRuns,
  type CheckState,
  checkState,
  type QuickRun,
  type QuickTestId,
  quickRuns,
  type SessionStep,
  sessionPlan,
} from "@study/core";
import { createRepository, schema } from "@study/db";
import { getLocalStore } from "../data/localStore";
import { useSettings } from "../settings/store";
import { activityLogged } from "../sync/useAutoSync";

export async function loadSession(now = Date.now()): Promise<SessionStep[]> {
  const store = await getLocalStore();
  return sessionPlan(await createRepository(store, schema.trainingAttempt).list(), now);
}

export interface CheckData {
  runs: BenchmarkRun[];
  state: CheckState;
}

export async function loadCheck(now = Date.now()): Promise<CheckData> {
  const store = await getLocalStore();
  const runs = benchmarkRuns(await createRepository(store, schema.benchmarkResult).list());
  return { runs, state: checkState(runs, useSettings.getState().benchmarkWeeks, now) };
}

/** Завершені швидкі тести, від найдавнішого. */
export async function loadQuickRuns(): Promise<QuickRun[]> {
  return quickRuns(await createRepository(await getLocalStore(), schema.benchmarkResult).list());
}

/** Час реакції на екрані й мишею різний, тому такі перевірки між собою не порівнюються. */
export const inputKind = () => (matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");

/** Кожен тест зберігається одразу: перервана перевірка не пропадає. */
export async function saveBenchmark(
  runId: string,
  test: BenchmarkId | QuickTestId,
  score: BenchmarkScore,
  durationMs: number,
): Promise<void> {
  const store = await getLocalStore();
  const at = Date.now();
  await createRepository(store, schema.benchmarkResult).insert({
    runId,
    test,
    ...score,
    input: inputKind(),
    at,
  });
  await createRepository(store, schema.activityLog).insert({
    kind: "training",
    minutes: Math.round((durationMs / 60_000) * 100) / 100,
    refId: `check:${test}`,
    at,
  });
  activityLogged();
}
