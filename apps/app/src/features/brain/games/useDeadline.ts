import { useCallback, useEffect, useRef, useState } from "react";

export type Feedback = "ok" | "wrong" | "late";

const FIRST_MS = 900;
const GAP_MS = 350;
const FEEDBACK_MS = 350;

/**
 * Потік коротких завдань, на кожне — обмежений час («Стрілки», «Зміна правил»).
 * `shown` — видно саме завдання; між завданнями поле порожнє, щоб очі повернулися в центр.
 */
export function useDeadline({
  count,
  deadlineMs,
  isRight,
  onDone,
}: {
  count: number;
  deadlineMs: number;
  /** Чи правильна для завдання `i` права кнопка. */
  isRight: (i: number) => boolean;
  onDone: (correct: number, durationMs: number) => void;
}) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"gap" | "show" | "feedback">("gap");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const correct = useRef(0);
  const startedAt = useRef(performance.now());
  const done = useRef(onDone);
  done.current = onDone;

  const settle = useCallback((result: Feedback) => {
    if (result === "ok") correct.current++;
    setFeedback(result);
    setPhase("feedback");
  }, []);

  useEffect(() => {
    const next = () => {
      if (index + 1 >= count) {
        done.current(correct.current, Math.round(performance.now() - startedAt.current));
        return;
      }
      setFeedback(null);
      setIndex(index + 1);
      setPhase("gap");
    };
    const id =
      phase === "gap"
        ? setTimeout(() => setPhase("show"), index === 0 ? FIRST_MS : GAP_MS)
        : phase === "show"
          ? setTimeout(() => settle("late"), deadlineMs)
          : setTimeout(next, FEEDBACK_MS);
    return () => clearTimeout(id);
  }, [phase, index, count, deadlineMs, settle]);

  const answer = useCallback(
    (right: boolean) => {
      if (phase === "show") settle(right === isRight(index) ? "ok" : "wrong");
    },
    [phase, index, isRight, settle],
  );
  return { index, shown: phase !== "gap", feedback, answer };
}
