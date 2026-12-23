import { marksToMarkdown } from "@study/core";
import { cn, Input, ScreenShell, Skeleton } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  type BookRow,
  listBooks,
  listMarks,
  loadToc,
  QUOTE_KINDS,
  type QuoteKind,
  saveNote,
} from "../../shared/books/store";
import type { MarkRow } from "../../shared/cards/cards";
import { useT } from "../../shared/i18n";
import { BigButton } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { TextButton } from "../../shared/words/WordCard";
import { MARK_BG } from "./BookText";
import { Editor } from "./MarkCard";

interface Data {
  books: Map<string, BookRow>;
  marks: MarkRow[];
  /** Назви розділів кожної книги. */
  titles: Map<string, string[]>;
}

function Filter({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center gap-2 rounded-md px-3.5 t-label-lg transition-state touch:min-h-11",
        on ? "bg-on-surface text-bg" : "bg-surface text-on-surface-variant",
      )}
    >
      {children}
    </button>
  );
}

/** Усі цитати й нотатки: однієї книги або всіх. Пошук, вид, копія в Markdown. */
export function QuotesScreen({ bookId }: { bookId?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<QuoteKind | null>(null);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [books, marks] = await Promise.all([listBooks(), listMarks(bookId)]);
    const shown = books.filter((b) => marks.some((m) => m.bookId === b.id) || b.id === bookId);
    const titles = new Map<string, string[]>();
    for (const b of shown)
      titles.set(
        b.id,
        (await loadToc(b.id)).map((s) => s.title),
      );
    setData({ books: new Map(shown.map((b) => [b.id, b])), marks, titles });
  }, [bookId]);
  useEffect(() => void refresh().catch(() => setFailed(true)), [refresh]);

  const groups = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    const found = data.marks.filter(
      (m) =>
        data.books.has(m.bookId) &&
        (!kind || m.kind === kind) &&
        (!needle || `${m.quote ?? ""}\n${m.note ?? ""}`.toLowerCase().includes(needle)),
    );
    return [...data.books.values()].flatMap((book) => {
      const marks = found.filter((m) => m.bookId === book.id);
      return marks.length > 0 ? [{ book, marks }] : [];
    });
  }, [data, kind, query]);

  const markdown = () =>
    groups
      .map(({ book, marks }) =>
        marksToMarkdown(book, data?.titles.get(book.id) ?? [], marks, (k) =>
          k === "note" ? t("books.note") : t(`books.kinds.${k as QuoteKind}`),
        ),
      )
      .join("\n");
  const book = bookId ? data?.books.get(bookId) : undefined;
  const bookNote = bookId ? data?.marks.find((m) => m.section === null) : undefined;

  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: t("books.quotes"),
        plain: true,
        large: true,
        back: (
          <IconLink
            to={bookId ? `/library/${bookId}` : "/library"}
            icon="arrow_back"
            label={t("common.back")}
          />
        ),
      }}
      primary={
        failed ? (
          <p className="t-body-lg text-error">{t("books.loadFailed")}</p>
        ) : !data ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {book && <p className="t-body-lg text-on-surface-variant">{book.title}</p>}
            {bookId &&
              (draft !== null ? (
                <Editor
                  label={t("books.bookNote")}
                  value={draft}
                  onChange={setDraft}
                  onSave={() =>
                    void saveNote(bookId, null, draft, bookNote)
                      .then(refresh)
                      .then(() => setDraft(null))
                      .catch(() => setFailed(true))
                  }
                  onCancel={() => setDraft(null)}
                />
              ) : (
                <BigButton
                  tone="quiet"
                  icon="edit_note"
                  onClick={() => setDraft(bookNote?.note ?? "")}
                >
                  {t(bookNote ? "books.editBookNote" : "books.bookNote")}
                </BigButton>
              ))}
            {data.marks.length === 0 ? (
              <div className="flex flex-col gap-1.5 py-6">
                <p className="t-title-lg">{t("books.noQuotes")}</p>
                <p className="t-body-lg text-on-surface-variant">{t("books.noQuotesHint")}</p>
              </div>
            ) : (
              <>
                <Input
                  icon="search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("books.searchQuotes")}
                  aria-label={t("books.searchQuotes")}
                />
                <div className="flex flex-wrap gap-2">
                  <Filter on={kind === null} onClick={() => setKind(null)}>
                    {t("books.allKinds")}
                  </Filter>
                  {QUOTE_KINDS.map((k) => (
                    <Filter key={k} on={kind === k} onClick={() => setKind(k)}>
                      <span className={cn("size-2.5 rounded-full", MARK_BG[k])} />
                      {t(`books.kinds.${k}`)}
                    </Filter>
                  ))}
                </div>
                {groups.length === 0 && (
                  <p className="t-body-lg text-on-surface-variant">{t("books.noHits")}</p>
                )}
                {groups.map(({ book: b, marks }) => (
                  <section key={b.id} className="flex flex-col gap-2">
                    {!bookId && <h2 className="pt-3 t-title-lg">{b.title}</h2>}
                    {marks.map((m, i) => (
                      <div key={m.id} className="flex flex-col">
                        {m.section !== null && m.section !== marks[i - 1]?.section && (
                          <h3 className="pt-3 pb-1 t-body-md text-on-surface-variant">
                            {data.titles.get(b.id)?.[m.section] ??
                              t("books.sectionNumber", { count: m.section + 1 })}
                          </h3>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/library/$bookId",
                              params: { bookId: b.id },
                              search: { s: m.section ?? undefined, b: m.startBlock ?? undefined },
                            })
                          }
                          className="-mx-3 flex gap-3.5 rounded-md p-3 text-left transition-state mouse:hover:bg-surface"
                        >
                          <span
                            className={cn(
                              "w-1 shrink-0 self-stretch rounded-full",
                              m.kind === "note"
                                ? "bg-surface-highest"
                                : MARK_BG[m.kind as QuoteKind],
                            )}
                          />
                          <span className="flex min-w-0 flex-1 flex-col gap-2">
                            {m.quote && (
                              <span className="line-clamp-8 whitespace-pre-line t-read">
                                {m.quote}
                              </span>
                            )}
                            {m.note && (
                              <span className="whitespace-pre-line t-body-md text-on-surface-variant">
                                {m.note}
                              </span>
                            )}
                          </span>
                        </button>
                      </div>
                    ))}
                  </section>
                ))}
                {groups.length > 0 && (
                  <TextButton
                    className="self-start"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(markdown())
                        .then(() => setCopied(true))
                        .catch(() => setFailed(true))
                    }
                  >
                    {t(copied ? "books.copied" : "books.copy")}
                  </TextButton>
                )}
              </>
            )}
          </div>
        )
      }
    />
  );
}
