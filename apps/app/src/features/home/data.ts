import type { SessionStep } from "@study/core";
import { COURSES, currentCourse } from "@study/courses";
import { type BookRow, listBooks } from "../../shared/books/store";
import { loadLessonResults } from "../../shared/courses/progress";
import { type RecentItem, recentMedia } from "../../shared/media/history";
import { type CheckData, loadCheck, loadSession } from "../../shared/training/data";

export interface TodayData {
  /** Недодивлене відео (локальний файл треба вибрати знову — плеєр про це скаже). */
  video: RecentItem | null;
  /** Книга, яку читаєш; новіше з двох (відео чи книга) — головна дія. */
  book: BookRow | null;
  /** Сесія вправ на сьогодні. */
  session: SessionStep[];
  check: CheckData | null;
  /** Курс, який проходиш зараз, і номер наступного уроку. */
  course: { title: string; to: string; number: number; total: number } | null;
}

export async function loadToday(): Promise<TodayData> {
  const [recent, books, session, check, lessons] = await Promise.all([
    recentMedia(),
    listBooks(),
    loadSession(),
    loadCheck(),
    loadLessonResults(),
  ]);
  const current = currentCourse(COURSES, lessons);
  const next = current?.progress.next;
  const video = recent.find((r) => !r.finished) ?? null;
  const book = books.find((b) => !b.finished) ?? null;
  const bookAt = book ? (book.lastReadAt ?? book.createdAt) : 0;
  const bookFirst = bookAt > (video?.lastWatchedAt ?? 0);
  return {
    video: bookFirst ? null : video,
    book: bookFirst ? book : null,
    session,
    check,
    course:
      current && next
        ? {
            title: current.course.title,
            to: `/courses/${current.course.id}/${next}`,
            number: current.course.lessons.indexOf(next) + 1,
            total: current.course.lessons.length,
          }
        : null,
  };
}
