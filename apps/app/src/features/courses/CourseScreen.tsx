import { courseProgress, lessonMinutes } from "@study/courses";
import { cn, Icon, ProgressBar, ScreenShell, Skeleton } from "@study/ui";
import { Link } from "@tanstack/react-router";
import { useT } from "../../shared/i18n";
import { BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { type CourseState, useCourse } from "./useCourse";

/** Поки курс вантажиться, його немає або він не відкрився. */
export function CourseFallback({ state }: { state: CourseState }) {
  const t = useT();
  if (state.status === "loading") return <Skeleton className="h-80 w-full" />;
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="t-body-lg" role="alert">
        {t(state.status === "missing" ? "courses.missing" : "courses.loadFailed")}
      </p>
      <BigLink to="/courses">{t("courses.toAll")}</BigLink>
    </div>
  );
}

/** План курсу: уроки по порядку, відкрити можна будь-який. */
export function CourseScreen({ courseId }: { courseId: string }) {
  const t = useT();
  const [state] = useCourse(courseId);
  const ready = state.status === "ready" ? state : null;
  const progress = ready && courseProgress(ready.info, ready.results);
  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: ready?.info.title ?? t("nav.courses"),
        plain: true,
        large: true,
        back: <IconLink to="/courses" icon="arrow_back" label={t("courses.toAll")} />,
      }}
      primary={
        !ready || !progress ? (
          <CourseFallback state={state} />
        ) : (
          <div className="flex flex-col gap-6 pb-6">
            <p className="t-body-lg text-on-surface-variant">{ready.info.about}</p>
            {progress.done.size > 0 && (
              <div className="flex flex-col gap-2">
                <span className="t-title-md tabular-nums">
                  {t("courses.doneOf", { done: progress.done.size, total: ready.lessons.length })}
                </span>
                <ProgressBar
                  value={progress.done.size / ready.lessons.length}
                  label={t("courses.progress", { title: ready.info.title })}
                />
              </div>
            )}
            {progress.next && (
              <BigLink to={`/courses/${courseId}/${progress.next}`}>
                {t(progress.done.size ? "courses.nextLesson" : "courses.start")}
              </BigLink>
            )}
            <ol className="flex flex-col">
              {ready.lessons.map((lesson, i) => {
                const done = progress.done.has(lesson.id);
                return (
                  <li key={lesson.id}>
                    <Link
                      to="/courses/$courseId/$lessonId"
                      params={{ courseId, lessonId: lesson.id }}
                      className="-mx-3 flex min-h-16 items-center gap-4 rounded-md px-3 py-2 transition-state mouse:hover:bg-surface"
                    >
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full t-label-lg tabular-nums",
                          done
                            ? "bg-accent text-on-accent"
                            : lesson.id === progress.next
                              ? "border-2 border-accent text-accent"
                              : "bg-surface text-on-surface-variant",
                        )}
                      >
                        {done ? <Icon name="check" size={18} /> : i + 1}
                      </span>
                      <span className="min-w-0 flex-1 t-title-md">
                        {lesson.title}
                        {done && <span className="sr-only">, {t("courses.passed")}</span>}
                      </span>
                      <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">
                        {t("common.minutesShort", { count: lessonMinutes(lesson) })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        )
      }
    />
  );
}
