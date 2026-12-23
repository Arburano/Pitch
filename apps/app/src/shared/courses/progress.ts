import type { LessonResult } from "@study/courses";
import { createRepository, schema } from "@study/db";
import { getLocalStore } from "../data/localStore";
import { activityLogged } from "../sync/useAutoSync";

export async function loadLessonResults(): Promise<LessonResult[]> {
  return createRepository(await getLocalStore(), schema.lessonAttempt).list();
}

export async function saveLessonResult(r: Omit<LessonResult, "at">): Promise<void> {
  await createRepository(await getLocalStore(), schema.lessonAttempt).insert({
    ...r,
    at: Date.now(),
  });
  activityLogged();
}
