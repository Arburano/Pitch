import { type CourseInfo, type Lesson, passed } from "@study/courses";
import { Icon, ScreenShell } from "@study/ui";
import { useEffect, useState } from "react";
import { addTextCard, textCards } from "../../shared/cards/cards";
import { saveLessonResult } from "../../shared/courses/progress";
import { useT } from "../../shared/i18n";
import { useTimeLog } from "../../shared/stats/useTimeLog";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { CourseFallback } from "./CourseScreen";
import { LessonBlocks } from "./LessonBlocks";
import { LessonQuiz } from "./LessonQuiz";
import { useCourse } from "./useCourse";

type Phase = { kind: "read" } | { kind: "quiz" } | { kind: "done"; correct: number };

/** Урок: прочитати й спробувати → три питання → картки в повторення → далі. */
export function LessonScreen({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const t = useT();
  const [state] = useCourse(courseId);
  const [phase, setPhase] = useState<Phase>({ kind: "read" });
  const ready = state.status === "ready" ? state : null;
  const lesson = ready?.lessons.find((l) => l.id === lessonId);
  useTimeLog("course", `${courseId}/${lessonId}`, Boolean(lesson) && phase.kind !== "done");
  // biome-ignore lint/correctness/useExhaustiveDependencies: новий крок уроку починається згори
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [phase.kind]);

  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title:
          ready && lesson
            ? t("courses.lessonOf", {
                number: ready.info.lessons.indexOf(lessonId) + 1,
                total: ready.lessons.length,
              })
            : t("nav.courses"),
        plain: true,
        large: true,
        back:
          phase.kind === "quiz" ? (
            <button
              type="button"
              aria-label={t("courses.toText")}
              title={t("courses.toText")}
              onClick={() => setPhase({ kind: "read" })}
              className="inline-flex size-9 touch:size-11 shrink-0 items-center justify-center rounded-md transition-state"
            >
              <Icon name="arrow_back" />
            </button>
          ) : (
            <IconLink to={`/courses/${courseId}`} icon="arrow_back" label={t("courses.toPlan")} />
          ),
      }}
      primary={
        !ready || !lesson ? (
          <CourseFallback state={ready ? { status: "missing" } : state} />
        ) : (
          <div className="flex flex-col gap-8 pb-8">
            {phase.kind === "read" && (
              <>
                <h2 className="-mb-2 t-headline-lg-m">{lesson.title}</h2>
                <LessonBlocks blocks={lesson.blocks} />
                <BigButton onClick={() => setPhase({ kind: "quiz" })}>
                  {t("courses.check", { count: lesson.quiz.length })}
                </BigButton>
              </>
            )}
            {phase.kind === "quiz" && (
              <LessonQuiz
                questions={lesson.quiz}
                onDone={(correct) => {
                  setPhase({ kind: "done", correct });
                }}
              />
            )}
            {phase.kind === "done" && (
              <Done
                info={ready.info}
                lesson={lesson}
                correct={phase.correct}
                onRetry={() => setPhase({ kind: "read" })}
              />
            )}
          </div>
        )
      }
    />
  );
}

function Done({
  info,
  lesson,
  correct,
  onRetry,
}: {
  info: CourseInfo;
  lesson: Lesson;
  correct: number;
  onRetry: () => void;
}) {
  const t = useT();
  const total = lesson.quiz.length;
  const ok = passed({ correct, total });
  const next = info.lessons[info.lessons.indexOf(lesson.id) + 1];
  const [saved, setSaved] = useState<"saving" | "ok" | "error">("saving");
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt — повтор після збою запису
  useEffect(() => {
    let live = true;
    saveLessonResult({ course: info.id, lesson: lesson.id, correct, total }).then(
      () => live && setSaved("ok"),
      () => live && setSaved("error"),
    );
    return () => {
      live = false;
    };
  }, [info.id, lesson.id, correct, total, attempt]);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <h2 className="t-title-lg">{t(ok ? "courses.passedTitle" : "courses.failedTitle")}</h2>
        <p className="t-body-lg text-on-surface-variant tabular-nums">
          {t(ok ? "courses.passedHint" : "courses.failedHint", { correct, total })}
        </p>
      </div>
      {saved === "error" && (
        <div role="alert" className="flex flex-col gap-3">
          <p className="t-body-md text-error">{t("courses.saveFailed")}</p>
          <BigButton
            tone="quiet"
            onClick={() => {
              setSaved("saving");
              setAttempt((a) => a + 1);
            }}
          >
            {t("courses.saveAgain")}
          </BigButton>
        </div>
      )}
      <LessonCards refId={`lesson:${info.id}/${lesson.id}`} cards={lesson.cards} />
      <div className="flex flex-col gap-3">
        {ok ? (
          next ? (
            <BigLink to={`/courses/${info.id}/${next}`}>{t("courses.nextLesson")}</BigLink>
          ) : (
            <BigLink to="/courses">{t("courses.toAll")}</BigLink>
          )
        ) : (
          <BigButton onClick={onRetry}>{t("courses.reread")}</BigButton>
        )}
        <BigLink to={`/courses/${info.id}`} tone="quiet">
          {t("courses.toPlan")}
        </BigLink>
      </div>
    </>
  );
}

/** Головне з уроку: одним дотиком іде в повторення. */
function LessonCards({ refId, cards }: { refId: string; cards: Lesson["cards"] }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "busy" | "added" | "error">("idle");
  useEffect(() => {
    textCards(refId)
      .then((own) => own.length && setState("added"))
      .catch(() => undefined);
  }, [refId]);
  async function add() {
    setState("busy");
    try {
      const own = new Set((await textCards(refId)).map((c) => c.front));
      for (const card of cards)
        if (!own.has(card.front)) await addTextCard({ kind: "text", refId, ...card });
      setState("added");
    } catch {
      setState("error");
    }
  }
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-surface p-5">
      <h2 className="t-title-lg">{t("courses.cards")}</h2>
      <dl className="flex flex-col gap-3.5">
        {cards.map((c) => (
          <div key={c.front} className="flex flex-col gap-0.5">
            <dt className="t-title-md">{c.front}</dt>
            <dd className="t-body-md text-on-surface-variant">{c.back}</dd>
          </div>
        ))}
      </dl>
      {state === "added" ? (
        <p
          className="flex min-h-(--st-btn) items-center gap-2 t-label-lg text-accent"
          role="status"
        >
          <Icon name="check" />
          {t("courses.cardsAdded")}
        </p>
      ) : (
        <BigButton tone="quiet" icon="style" disabled={state === "busy"} onClick={() => void add()}>
          {t("courses.cardsAdd", { count: cards.length })}
        </BigButton>
      )}
      {state === "error" && (
        <p role="alert" className="t-body-md text-error">
          {t("courses.saveFailed")}
        </p>
      )}
    </section>
  );
}
