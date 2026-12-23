import { createRng } from "@study/core";
import type { Question } from "@study/courses";
import { cn, Icon } from "@study/ui";
import { useMemo, useState } from "react";
import { useT } from "../../shared/i18n";
import { BigButton } from "../../shared/ui/Big";

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  return items
    .map((item) => ({ item, order: rng() }))
    .sort((a, b) => a.order - b.order)
    .map((x) => x.item);
}

/** Перевірка після уроку: по одному питанню, пояснення одразу після відповіді. */
export function LessonQuiz({
  questions,
  onDone,
}: {
  questions: Question[];
  onDone: (correct: number) => void;
}) {
  const t = useT();
  const asked = useMemo(() => {
    const rng = createRng();
    return questions.map((q) => ({ ...q, order: shuffled([...q.options.keys()], rng) }));
  }, [questions]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState(0);
  const q = asked[index];
  if (!q) return null;
  const last = index === asked.length - 1;
  return (
    <div className="flex flex-col gap-4">
      <span className="t-body-md text-on-surface-variant tabular-nums">
        {t("courses.question", { number: index + 1, total: asked.length })}
      </span>
      <h2 className="t-title-lg">{q.q}</h2>
      <ul className="flex flex-col gap-3">
        {q.order.map((option) => {
          const right = option === q.answer;
          const open = picked !== null;
          return (
            <li key={option}>
              <button
                type="button"
                data-right={right || undefined}
                disabled={open}
                onClick={() => {
                  setPicked(option);
                  if (right) setCorrect((c) => c + 1);
                }}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-btn border-2 border-transparent bg-surface px-4.5 py-3 text-left t-body-lg transition-state",
                  !open && "mouse:hover:bg-surface-high",
                  open && right && "border-accent",
                  open && !right && picked === option && "border-danger",
                  open && !right && picked !== option && "opacity-50",
                )}
              >
                <span className="min-w-0 flex-1">{q.options[option]}</span>
                {open && right && <Icon name="check" className="text-accent" />}
                {open && !right && picked === option && (
                  <Icon name="close" className="text-danger" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <div aria-live="polite" className="flex flex-col gap-4">
        {picked !== null && (
          <>
            <p className="t-body-lg">
              <strong className="font-bold">
                {t(picked === q.answer ? "courses.right" : "courses.wrong")}
              </strong>{" "}
              {q.why}
            </p>
            <BigButton
              onClick={() => {
                if (last) return onDone(correct);
                setPicked(null);
                setIndex(index + 1);
              }}
            >
              {t(last ? "courses.finish" : "common.next")}
            </BigButton>
          </>
        )}
      </div>
    </div>
  );
}
