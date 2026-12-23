import type { RecallItem, Thesis } from "@study/core";
import { cn, Icon } from "@study/ui";
import { useEffect, useState } from "react";
import { aiErrorKind } from "../../shared/ai/client";
import { ensureAi } from "../../shared/ai/consent";
import { checkRecall, savedStudy, studyChapter } from "../../shared/books/ai";
import { listMarks, saveNote } from "../../shared/books/store";
import type { MarkRow } from "../../shared/cards/cards";
import { type MessageKey, useT } from "../../shared/i18n";
import { useTimeLog } from "../../shared/stats/useTimeLog";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { TextButton } from "../../shared/words/WordCard";
import { ChapterFrame, GroundedRow } from "./ChapterFrame";
import { type Chapter, useChapter, useChapterCards } from "./useChapter";

/** Переказ: книга закрита, пишеш, що запам'ятав, потім бачиш, що пропущено. */
export function RecallScreen({ bookId, section }: { bookId: string; section: number }) {
  const t = useT();
  const chapter = useChapter(bookId, section);
  return (
    <ChapterFrame
      chapter={chapter}
      bookId={bookId}
      section={section}
      title={t("books.recallTitle")}
    >
      {(c) => <Recall chapter={c} bookId={bookId} section={section} />}
    </ChapterFrame>
  );
}

type Result =
  | { kind: "ai"; theses: Thesis[]; items: RecallItem[] }
  /** Без ШІ: звіряєш зі своїми виділеннями. */
  | { kind: "self"; quotes: MarkRow[] };

function Recall({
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
  const draftKey = `recall:${bookId}:${section}`;
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey) ?? "");
  const [marks, setMarks] = useState<MarkRow[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  useTimeLog("reading", bookId, true);

  // Подивився в книгу і повернувся — написане на місці.
  useEffect(() => sessionStorage.setItem(draftKey, text), [draftKey, text]);
  useEffect(() => {
    listMarks(bookId)
      .then((list) => setMarks(list.filter((m) => m.section === section)))
      .catch(() => undefined);
  }, [bookId, section]);

  const self = () => setResult({ kind: "self", quotes: marks.filter((m) => m.quote !== null) });
  async function check() {
    if (!(await ensureAi())) return;
    setBusy(true);
    setError(null);
    try {
      const study = (await savedStudy(title, blocks)) ?? (await studyChapter(title, blocks));
      if (study.theses.length === 0) self();
      else
        setResult({
          kind: "ai",
          theses: study.theses,
          items: await checkRecall(study.theses, text),
        });
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setBusy(false);
    }
  }
  async function keep() {
    const note = marks.find((m) => m.quote === null);
    try {
      await saveNote(bookId, section, [note?.note, text].filter(Boolean).join("\n\n"), note);
      setSaved(true);
    } catch {
      setError("books.saveFailed");
    }
  }

  const ready = text.trim().length >= 20;
  if (!result)
    return (
      <>
        <label className="flex flex-col gap-3">
          <span className="t-body-lg">{t("books.recallHint")}</span>
          <textarea
            // biome-ignore lint/a11y/noAutofocus: екран існує саме щоб писати
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            className="w-full resize-y rounded-lg bg-surface p-4 t-body-lg outline-none focus-visible:outline-2 focus-visible:outline-accent landscape:h-36"
          />
        </label>
        {error && (
          <p className="t-body-md text-error" role="alert">
            {t(error)}
          </p>
        )}
        {book.aiAllowed ? (
          <>
            <BigButton disabled={!ready || busy} onClick={() => void check()}>
              {t(busy ? "books.checking" : "books.check")}
            </BigButton>
            <TextButton className="self-center" disabled={!ready || busy} onClick={self}>
              {t("books.checkSelf")}
            </TextButton>
          </>
        ) : (
          <BigButton disabled={!ready} onClick={self}>
            {t("books.checkSelf")}
          </BigButton>
        )}
      </>
    );

  return (
    <>
      {result.kind === "ai" ? (
        <AiResult result={result} bookId={bookId} section={section} />
      ) : (
        <SelfResult quotes={result.quotes} />
      )}
      <section className="flex flex-col gap-2">
        <h2 className="t-title-lg">{t("books.yourRecall")}</h2>
        <p className="whitespace-pre-line t-body-lg text-on-surface-variant">{text}</p>
        {error && (
          <p className="t-body-md text-error" role="alert">
            {t(error)}
          </p>
        )}
        <TextButton className="self-start" disabled={saved} onClick={() => void keep()}>
          {t(saved ? "books.keptAsNote" : "books.keepAsNote")}
        </TextButton>
      </section>
      <div className="grid gap-3 landscape:grid-cols-2 medium:grid-cols-2 expanded:grid-cols-2">
        <BigLink to={`/library/${bookId}`} search={{ s: section }}>
          {t("books.toChapter")}
        </BigLink>
        <BigButton
          tone="quiet"
          onClick={() => {
            setText("");
            setSaved(false);
            setResult(null);
          }}
        >
          {t("books.again")}
        </BigButton>
      </div>
    </>
  );
}

function AiResult({
  result: { theses, items },
  bookId,
  section,
}: {
  result: Extract<Result, { kind: "ai" }>;
  bookId: string;
  section: number;
}) {
  const t = useT();
  const cards = useChapterCards(bookId, section);
  const covered = items.filter((i) => i.covered).length;
  const missed = theses.flatMap((x, i) =>
    items[i]?.covered || !x.question ? [] : [{ front: x.question, back: x.claim }],
  );
  const toAdd = missed.filter((m) => !cards.has(m.front));
  return (
    <section className="flex flex-col gap-4">
      <p className="t-display-lg-m">{t("books.recalled", { covered, total: theses.length })}</p>
      <ul className="flex flex-col gap-3">
        {theses.map((x, i) => {
          const item = items[i];
          return (
            <GroundedRow
              key={x.claim}
              bookId={bookId}
              section={section}
              block={x.block}
              quote={x.quote}
              lead={
                <span className="flex size-6 shrink-0 translate-y-2 items-center justify-center">
                  <Icon
                    name={item?.covered ? "check_circle" : "radio_button_unchecked"}
                    filled={item?.covered}
                    size={24}
                    className={item?.covered ? "text-accent" : "text-on-surface-muted"}
                  />
                  <span className="sr-only">
                    {t(item?.covered ? "books.mentioned" : "books.missed")}
                  </span>
                </span>
              }
            >
              <span className={cn("t-title-md", item?.covered && "text-on-surface-variant")}>
                {x.claim}
              </span>
              {item?.note && <span className="t-body-md">{item.note}</span>}
            </GroundedRow>
          );
        })}
      </ul>
      {toAdd.length > 0 ? (
        <BigButton onClick={() => void cards.addAll(toAdd)}>
          {t("books.addMissed", { count: toAdd.length })}
        </BigButton>
      ) : (
        missed.length > 0 && (
          <p className="flex items-center gap-2 t-label-lg text-accent">
            <Icon name="check" />
            {t("books.missedInCards")}
          </p>
        )
      )}
    </section>
  );
}

function SelfResult({ quotes }: { quotes: MarkRow[] }) {
  const t = useT();
  if (quotes.length === 0) return <p className="t-body-lg">{t("books.selfEmpty")}</p>;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="t-title-lg">{t("books.selfTitle")}</h2>
      <ul className="flex flex-col gap-4">
        {quotes.map((m) => (
          <li key={m.id} className="flex flex-col gap-1 border-l-4 border-surface-highest pl-4">
            <span className="whitespace-pre-line t-read">{m.quote}</span>
            {m.note && <span className="t-body-md text-on-surface-variant">{m.note}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
