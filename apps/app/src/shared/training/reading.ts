import { type ReadingModeId, type ReadingResult, usualWpm } from "@study/core";
import { createRepository, schema } from "@study/db";
import { useEffect, useState } from "react";
import { getLocalStore } from "../data/localStore";
import { activityLogged } from "../sync/useAutoSync";

export async function loadReadings(): Promise<ReadingResult[]> {
  return createRepository(await getLocalStore(), schema.readingAttempt).list();
}

export interface NewReading {
  mode: ReadingModeId;
  wpm: number;
  words: number;
  correct: number;
  total: number;
  sourceKind: "builtin" | "book";
  sourceId: string;
  durationMs: number;
}

export async function saveReading(r: NewReading): Promise<void> {
  const store = await getLocalStore();
  const at = Date.now();
  await createRepository(store, schema.readingAttempt).insert({ ...r, at });
  await createRepository(store, schema.activityLog).insert({
    kind: "training",
    minutes: Math.round((r.durationMs / 60_000) * 100) / 100,
    refId: `reading:${r.mode}`,
    at,
  });
  activityLogged();
}

/** Виміряна звична швидкість читання; undefined — ще не міряли. */
export function useUsualWpm(): number | undefined {
  const [wpm, setWpm] = useState<number>();
  useEffect(() => {
    loadReadings()
      .then((rows) => setWpm(usualWpm(rows)))
      .catch(() => undefined);
  }, []);
  return wpm;
}
