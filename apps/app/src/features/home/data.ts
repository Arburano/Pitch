import { startOfDay } from "@study/core";
import { createRepository, schema } from "@study/db";
import { getLocalStore } from "../../shared/data/localStore";
import { type RecentItem, recentMedia } from "../../shared/media/history";

export interface TodayData {
  /** Недодивлене відео (локальний файл треба вибрати знову — плеєр про це скаже). */
  video: RecentItem | null;
  /** Скільки вправ зроблено сьогодні. */
  trainedToday: number;
}

export async function loadToday(now = Date.now()): Promise<TodayData> {
  const store = await getLocalStore();
  const [recent, attempts] = await Promise.all([
    recentMedia(),
    createRepository(store, schema.trainingAttempt).list(),
  ]);
  const from = startOfDay(now);
  return {
    video: recent.find((r) => !r.finished) ?? null,
    trainedToday: attempts.filter((a) => a.at >= from).length,
  };
}
