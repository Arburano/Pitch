import { bestWpm, READING_MODES, type ReadingResult, usualWpm } from "@study/core";
import { cn, Icon, ScreenShell, SegmentedControl, Skeleton, useLayoutClass } from "@study/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type BookRow, listBooks } from "../../../shared/books/store";
import { useT } from "../../../shared/i18n";
import { useSettings } from "../../../shared/settings/store";
import { loadReadings } from "../../../shared/training/reading";
import { BigLink } from "../../../shared/ui/Big";
import { IconLink } from "../../../shared/ui/ButtonLink";

/** Скорочитання: звична швидкість, чотири вправи і з чого читати. */
export function ReadingScreen() {
  const t = useT();
  const { readingSource, setReadingSource } = useSettings();
  const compact = useLayoutClass() === "compact";
  const [attempts, setAttempts] = useState<ReadingResult[] | null>(null);
  const [books, setBooks] = useState<BookRow[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([loadReadings(), listBooks()])
      .then(([a, b]) => {
        setAttempts(a);
        setBooks(b.filter((x) => x.aiAllowed));
      })
      .catch(() => setFailed(true));
  }, []);

  const usual = attempts ? usualWpm(attempts) : undefined;
  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: t("reading.title"),
        plain: true,
        large: true,
        back: <IconLink to="/brain" icon="arrow_back" label={t("training.backToBrain")} />,
      }}
      primary={
        failed ? (
          <p className="t-body-lg text-error" role="alert">
            {t("training.loadFailed")}
          </p>
        ) : !attempts ? (
          <Skeleton className="h-60 w-full" />
        ) : (
          <div className="flex flex-col gap-6 pb-6">
            {usual ? (
              <div className="flex flex-col gap-1">
                <span className="t-body-md text-on-surface-variant">{t("reading.usual")}</span>
                <span className="t-display-lg-m tabular-nums">
                  {t("reading.wpm", { value: usual })}
                </span>
              </div>
            ) : (
              <>
                <p className="t-body-lg">{t("reading.intro")}</p>
                <BigLink to="/brain/reading/normal">{t("reading.measure")}</BigLink>
              </>
            )}
            <ul className="flex flex-col">
              {READING_MODES.filter((m) => m !== "normal" || usual).map((mode) => {
                const best = bestWpm(attempts, mode);
                return (
                  <li key={mode}>
                    <Link
                      to="/brain/reading/$mode"
                      params={{ mode }}
                      className="-mx-3 flex min-h-16 items-center gap-4 rounded-md px-3 py-2 transition-state mouse:hover:bg-surface"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="t-title-md">{t(`reading.modes.${mode}.title`)}</span>
                        <span className="t-body-md text-on-surface-variant">
                          {t(`reading.modes.${mode}.short`)}
                        </span>
                      </span>
                      {best && (
                        <span className="shrink-0 t-title-md tabular-nums">
                          {t("reading.wpm", { value: best })}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <section className="flex flex-col gap-3">
              <h2 className="t-title-lg">{t("reading.source")}</h2>
              <SegmentedControl
                block={compact}
                className="self-start compact:self-stretch"
                label={t("reading.source")}
                value={readingSource}
                onChange={setReadingSource}
                options={[
                  { value: "uk", label: t("reading.sourceUk") },
                  { value: "en", label: t("reading.sourceEn") },
                  { value: "book", label: t("reading.sourceBook") },
                ]}
              />
              {readingSource === "book" ? (
                <BookChoice books={books} />
              ) : (
                <p className="t-body-md text-on-surface-variant">{t("reading.builtinHint")}</p>
              )}
            </section>
            <p className="t-body-md text-on-surface-muted">{t("reading.about")}</p>
          </div>
        )
      }
    />
  );
}

function BookChoice({ books }: { books: BookRow[] }) {
  const t = useT();
  const { readingBook, setReadingBook } = useSettings();
  if (books.length === 0)
    return (
      <>
        <p className="t-body-md text-on-surface-variant">{t("reading.noBooks")}</p>
        <BigLink to="/library" tone="quiet">
          {t("reading.toLibrary")}
        </BigLink>
      </>
    );
  const chosen = books.find((b) => b.id === readingBook) ?? books[0];
  return (
    <>
      <p className="t-body-md text-on-surface-variant">{t("reading.bookHint")}</p>
      <ul className="flex flex-col gap-2">
        {books.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              aria-pressed={b.id === chosen?.id}
              onClick={() => setReadingBook(b.id)}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-md px-4 py-2 text-left t-title-md transition-state",
                b.id === chosen?.id ? "bg-surface-high" : "bg-surface text-on-surface-variant",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{b.title}</span>
              {b.id === chosen?.id && <Icon name="check" className="text-accent" />}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
