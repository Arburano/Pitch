import type { CourseInfo } from "./index";

export interface LessonResult {
  course: string;
  lesson: string;
  correct: number;
  total: number;
  at: number;
}
/** Урок зараховано, коли хоч раз вірних відповідей дві третини або більше. */
export const passed = (r: Pick<LessonResult, "correct" | "total">) => r.correct * 3 >= r.total * 2;

export interface CourseProgress {
  done: ReadonlySet<string>;
  /** Перший незарахований урок; якщо всі зараховано — немає. */
  next?: string;
  lastAt: number;
}
export function courseProgress(
  course: Pick<CourseInfo, "id" | "lessons">,
  results: readonly LessonResult[],
): CourseProgress {
  const own = results.filter((r) => r.course === course.id);
  const done = new Set(own.filter(passed).map((r) => r.lesson));
  return {
    done: new Set(course.lessons.filter((l) => done.has(l))),
    next: course.lessons.find((l) => !done.has(l)),
    lastAt: own.reduce((m, r) => Math.max(m, r.at), 0),
  };
}
/** Курс, який зараз проходять: останній за часом із незавершених. */
export function currentCourse<T extends Pick<CourseInfo, "id" | "lessons">>(
  courses: readonly T[],
  results: readonly LessonResult[],
): { course: T; progress: CourseProgress } | null {
  const open = courses
    .map((course) => ({ course, progress: courseProgress(course, results) }))
    .filter((c) => c.progress.lastAt && c.progress.next)
    .sort((a, b) => b.progress.lastAt - a.progress.lastAt);
  return open[0] ?? null;
}
