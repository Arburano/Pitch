import {
  COURSES,
  type CourseInfo,
  courseProgress,
  currentCourse,
  type LessonResult,
} from "@study/courses";
import { Icon, ProgressBar, Skeleton } from "@study/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { loadLessonResults } from "../../shared/courses/progress";
import { useT } from "../../shared/i18n";
import { BigLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";

/** «Курси»: продовжити свій або почати один із готових. */
export function CoursesScreen() {
  const t = useT();
  const [results, setResults] = useState<LessonResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadLessonResults()
      .then(setResults)
      .catch(() => setFailed(true));
  }, []);

  if (!results)
    return (
      <HeroScreen art="courses" title={t("nav.courses")}>
        {failed ? (
          <p className="t-body-md text-error" role="alert">
            {t("courses.loadFailed")}
          </p>
        ) : (
          <Skeleton className="h-60 w-full" />
        )}
      </HeroScreen>
    );
  const current = currentCourse(COURSES, results);
  const first = COURSES[0] as CourseInfo;
  const lead = current?.course ?? first;
  const next = current?.progress.next ?? lead.lessons[0];
  return (
    <HeroScreen art="courses" title={t("nav.courses")}>
      <div className="flex flex-col gap-1.5">
        <h2 className="t-title-lg">{lead.title}</h2>
        <p className="t-body-md text-on-surface-variant">{lead.about}</p>
      </div>
      <BigLink to={`/courses/${lead.id}/${next}`}>
        {current
          ? t("courses.continue", {
              number: lead.lessons.indexOf(next as string) + 1,
              total: lead.lessons.length,
            })
          : t("courses.start")}
      </BigLink>
      <h2 className="pt-2 t-title-lg">{t("courses.all")}</h2>
      <ul className="flex flex-col gap-2.5">
        {COURSES.map((course) => {
          const done = courseProgress(course, results).done.size;
          return (
            <li key={course.id}>
              <Link
                to="/courses/$courseId"
                params={{ courseId: course.id }}
                className="flex flex-col gap-2.5 rounded-btn bg-surface px-4.5 py-3.5 transition-state mouse:hover:bg-surface-high"
              >
                <span className="flex items-center gap-3">
                  <Icon name={course.icon} className="text-accent" />
                  <span className="min-w-0 flex-1 t-title-md">{course.title}</span>
                  <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">
                    {done
                      ? t("courses.doneOf", { done, total: course.lessons.length })
                      : t("courses.lessons", { count: course.lessons.length })}
                  </span>
                </span>
                {done > 0 && (
                  <ProgressBar
                    value={done / course.lessons.length}
                    label={t("courses.progress", { title: course.title })}
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </HeroScreen>
  );
}
