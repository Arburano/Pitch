import {
  countWords,
  createRng,
  type Passage,
  type ReadingQuestion,
  shuffleQuestion,
} from "@study/core";
import { cn } from "@study/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { GameStatus } from "../games/GameStatus";

export interface Answered {
  question: ReadingQuestion;
  ok: boolean;
}

/** Питання після читання: тексту вже не видно, правильність показуємо в кінці. */
export function Questions({
  passage,
  onDone,
}: {
  passage: Passage;
  onDone: (answers: Answered[]) => void;
}) {
  const questions = useMemo(() => {
    const rng = createRng();
    return passage.questions.map((q) => shuffleQuestion(rng, q));
  }, [passage]);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const question = questions[answers.length];

  function pick(option: number) {
    if (!question) return;
    const next = [...answers, { question, ok: option === question.answer }];
    setAnswers(next);
    if (next.length === questions.length) onDone(next);
  }
  if (!question) return null;
  return (
    <div className="flex flex-col gap-2">
      <GameStatus index={answers.length} total={questions.length} />
      <h2 className="pb-4 t-title-lg">{question.q}</h2>
      <ul className="flex flex-col gap-3">
        {question.options.map((option, i) => (
          <li key={option}>
            <button
              type="button"
              data-right={i === question.answer || undefined}
              onClick={() => pick(i)}
              className="min-h-14 w-full rounded-btn bg-surface-high px-5 py-3 text-left t-body-lg transition-state mouse:hover:bg-surface-highest"
            >
              {option}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Пошук: питання вгорі, знайти абзац із відповіддю. Рахується перше торкання. */
export function FindInText({
  passage,
  onDone,
}: {
  passage: Passage;
  onDone: (answers: Answered[], scannedWords: number, durationMs: number) => void;
}) {
  const t = useT();
  const questions = useMemo(() => {
    const rng = createRng();
    return passage.questions.map((q) => ({ q, order: rng() })).sort((a, b) => a.order - b.order);
  }, [passage]);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [wrong, setWrong] = useState<number | null>(null);
  const startedAt = useRef(performance.now());
  const scanned = useRef(0);
  const top = useRef<HTMLDivElement>(null);
  const question = questions[answers.length]?.q;

  // Кожне питання — пошук від початку тексту.
  useEffect(() => {
    if (question) top.current?.scrollIntoView({ block: "start" });
  }, [question]);

  function pick(paragraph: number) {
    if (!question) return;
    const ok = paragraph === question.paragraph;
    setWrong(ok ? null : paragraph);
    // Переглянуто все від початку до абзацу з відповіддю.
    scanned.current += passage.paragraphs
      .slice(0, question.paragraph + 1)
      .reduce((sum, p) => sum + countWords(p), 0);
    const next = [...answers, { question, ok }];
    setAnswers(next);
    if (next.length === questions.length)
      onDone(next, scanned.current, Math.round(performance.now() - startedAt.current));
  }
  if (!question) return null;
  return (
    <div ref={top} className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 flex flex-col gap-2 bg-bg pt-2 pb-4">
        <GameStatus
          index={answers.length}
          total={questions.length}
          feedback={answers.length ? (answers.at(-1)?.ok ? "ok" : "wrong") : null}
        />
        <h2 className="t-title-lg">{question.q}</h2>
      </div>
      {passage.paragraphs.map((p, i) => (
        <button
          key={p}
          type="button"
          data-right={i === question.paragraph || undefined}
          aria-label={t("reading.paragraph", { n: i + 1 })}
          onClick={() => pick(i)}
          className={cn(
            "rounded-lg bg-surface p-4 text-left t-read transition-state mouse:hover:bg-surface-high",
            wrong === i && "outline-2 outline-error",
          )}
        >
          {p}
        </button>
      ))}
    </div>
  );
}
