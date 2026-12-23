import { type CourseInfo, courseById, type Lesson, type LessonResult } from "@study/courses";
import { useCallback, useEffect, useState } from "react";
import { loadLessonResults } from "../../shared/courses/progress";

export type CourseState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "ready"; info: CourseInfo; lessons: Lesson[]; results: LessonResult[] };

/** Курс із текстом уроків (окремий шматок збірки) і власними результатами. */
export function useCourse(courseId: string): [CourseState, () => void] {
  const [state, setState] = useState<CourseState>({ status: "loading" });
  const load = useCallback(() => {
    const info = courseById(courseId);
    if (!info) return setState({ status: "missing" });
    Promise.all([info.load(), loadLessonResults()])
      .then(([lessons, results]) => setState({ status: "ready", info, lessons, results }))
      .catch(() => setState({ status: "error" }));
  }, [courseId]);
  useEffect(load, [load]);
  return [state, load];
}
