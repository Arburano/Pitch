import { startOfDay } from "@study/core";
import { createRepository, schema } from "@study/db";
import { type BookRow, listBooks } from "../../shared/books/store";
import { getLocalStore } from "../../shared/data/localStore";
import { type RecentItem, recentMedia } from "../../shared/media/history";

export interface TodayData {
  /** Недодивлене відео (локальний файл треба вибрати знову — плеєр про це скаже). */
  video: RecentItem | null;
  /** Книга, яку читаєш; новіше з двох (відео чи книга) — головна дія. */
  book: BookRow | null;
  /** Скільки вправ зроблено сьогодні. */
  trainedToday: number;
}

export async function loadToday(now = Date.now()): Promise<TodayData> {
  const store = await getLocalStore();
  const [recent, books, attempts] = await Promise.all([
    recentMedia(),
    listBooks(),
    createRepository(store, schema.trainingAttempt).list(),
  ]);
  const from = startOfDay(now);
  const video = recent.find((r) => !r.finished) ?? null;
  const book = books.find((b) => !b.finished) ?? null;
  const bookAt = book ? (book.lastReadAt ?? book.createdAt) : 0;
  const bookFirst = bookAt > (video?.lastWatchedAt ?? 0);
  return {
    video: bookFirst ? null : video,
    book: bookFirst ? book : null,
    trainedToday: attempts.filter((a) => a.at >= from).length,
  };
}
