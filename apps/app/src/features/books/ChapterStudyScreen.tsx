import type { ChapterStudy } from "@study/core";
import { Skeleton } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { aiErrorKind } from "../../shared/ai/client";
import { ensureAi } from "../../shared/ai/consent";
import { savedStudy, studyChapter } from "../../shared/books/ai";
import { type MessageKey, useT } from "../../shared/i18n";
import { useTimeLog } from "../../shared/stats/useTimeLog";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { ChapterFrame, GroundedRow } from "./ChapterFrame";
import { type Chapter, useChapter, useChapterCards } from "./useChapter";

/** Розбір розділу: головні думки, слабкі місця, терміни. Кожен пункт веде до свого абзацу. */
export function ChapterStudyScreen({ bookId, section }: { bookId: string; section: number }) {
  const t = useT();
  const chapter = useChapter(bookId, section);
  return (
    <ChapterFrame chapter={chapter} bookId={bookId} section={section} title={t("books.study")}>
      {(c) => <Study chapter={c} bookId={bookId} section={section} />}
    </ChapterFrame>
  );
}

function Study({
  chapter,
  bookId,
  section,
}: {
  chapter: Chapter;
  bookId: string;
  section: number;
}) {
  const t = useT();
  const { title, blocks, book } = chapter;
  const [study, setStudy] = useState<ChapterStudy | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const cards = useChapterCards(bookId, section);
  useTimeLog("reading", bookId, study != null);

  useEffect(() => {
    savedStudy(title, blocks)
      .then(setStudy)
      .catch(() => setStudy(null));
  }, [title, blocks]);

  async function run() {
    if (!(await ensureAi())) return;
    setBusy(true);
    setError(null);
    try {
      setStudy(await studyChapter(title, blocks));
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setBusy(false);
    }
  }

  if (study === undefined || busy)
    return (
      <div className="flex flex-col gap-4">
        {busy && <p className="t-title-md">{t("books.studying")}</p>}
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  if (study === null)
    return (
      <>
        <p className="t-body-lg">{t("books.studyHint")}</p>
        {error && (
          <p className="t-body-md text-error" role="alert">
            {t(error)}
          </p>
        )}
        {book.aiAllowed ? (
          <BigButton onClick={() => void run()}>{t("books.studyRun")}</BigButton>
        ) : (
          <p className="t-body-md text-on-surface-variant">{t("books.studyOff")}</p>
        )}
      </>
    );
  if (study.theses.length === 0)
    return <p className="t-body-lg text-on-surface-variant">{t("books.studyEmpty")}</p>;

  const questions = study.theses.flatMap((x) =>
    x.question ? [{ front: x.question, back: x.claim }] : [],
  );
  const missing = questions.filter((q) => !cards.has(q.front));
  return (
    <>
      <Part title={t("books.theses")}>
        {study.theses.map((x) => (
          <GroundedRow
            key={x.claim}
            bookId={bookId}
            section={section}
            block={x.block}
            quote={x.quote}
            card={
              x.question
                ? {
                    added: cards.has(x.question),
                    onToggle: () => void cards.toggle(x.question, x.claim),
                  }
                : undefined
            }
          >
            <span className="t-title-md">{x.claim}</span>
            {x.question && <span className="t-body-md text-on-surface-variant">{x.question}</span>}
          </GroundedRow>
        ))}
      </Part>
      {missing.length > 0 && (
        <BigButton tone="quiet" onClick={() => void cards.addAll(missing)}>
          {t("books.addQuestions", { count: missing.length })}
        </BigButton>
      )}
      {study.terms.length > 0 && (
        <Part title={t("books.terms")}>
          {study.terms.map((x) => (
            <GroundedRow
              key={x.term}
              bookId={bookId}
              section={section}
              block={x.block}
              quote={x.quote}
              card={{
                added: cards.has(x.term),
                onToggle: () => void cards.toggle(x.term, x.meaning),
              }}
            >
              <span className="t-title-md">{x.term}</span>
              <span className="t-body-lg text-on-surface-variant">{x.meaning}</span>
            </GroundedRow>
          ))}
        </Part>
      )}
      {study.weak.length > 0 && (
        <Part title={t("books.weak")}>
          {study.weak.map((x) => (
            <GroundedRow
              key={x.text}
              bookId={bookId}
              section={section}
              block={x.block}
              quote={x.quote}
            >
              <span className="t-body-lg">{x.text}</span>
            </GroundedRow>
          ))}
        </Part>
      )}
      <BigLink to={`/library/${bookId}/recall/${section}`}>{t("books.recall")}</BigLink>
      <p className="t-body-md text-on-surface-muted">{t("books.studyNote")}</p>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="t-title-lg">{title}</h2>
      <ul className="flex flex-col gap-3">{children}</ul>
    </section>
  );
}
