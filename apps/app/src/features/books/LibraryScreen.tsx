import { Icon, Skeleton } from "@study/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { type BookRow, coverKey, listBooks, listMarks } from "../../shared/books/store";
import { useFileUrl } from "../../shared/data/useFileUrl";
import { useT } from "../../shared/i18n";
import { BigLink, RowLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { AddBook } from "./AddBook";

/** «Книги»: читати далі, додати, цитати, решта полиці. */
export function LibraryScreen() {
  const t = useT();
  const navigate = useNavigate();
  const [books, setBooks] = useState<BookRow[] | null>(null);
  const [quotes, setQuotes] = useState(0);

  const refresh = useCallback(async () => {
    const [list, marks] = await Promise.all([listBooks(), listMarks()]);
    setBooks(list);
    setQuotes(marks.length);
  }, []);
  useEffect(() => void refresh().catch(() => setBooks([])), [refresh]);

  const last = books?.find((b) => !b.finished);
  const rest = books?.filter((b) => b !== last) ?? [];
  const status = (b: BookRow) =>
    b.finished
      ? t("books.finished")
      : b.lastReadAt
        ? t("books.read", { value: Math.round(b.progress * 100) })
        : t("books.notStarted");
  const add = (
    <AddBook
      onAdded={(id, count) => {
        if (count === 1) void navigate({ to: "/library/$bookId", params: { bookId: id } });
        else void refresh();
      }}
    />
  );

  return (
    <HeroScreen art="books" title={t("nav.library")}>
      {!books ? (
        <Skeleton className="h-28 w-full" />
      ) : last ? (
        <>
          <div className="flex items-center gap-4">
            <Cover book={last} size="large" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <h2 className="line-clamp-3 t-title-lg break-words">{last.title}</h2>
              <p className="line-clamp-2 t-body-md text-on-surface-variant tabular-nums">
                {[last.author, status(last)].filter(Boolean).join(", ")}
              </p>
            </div>
          </div>
          <BigLink to={`/library/${last.id}`}>
            {t(last.lastReadAt ? "books.continue" : "books.start")}
          </BigLink>
          {add}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">{t("books.emptyTitle")}</h2>
            <p className="t-body-md text-on-surface-variant">{t("books.emptyHint")}</p>
          </div>
          {add}
        </>
      )}
      {quotes > 0 && (
        <RowLink
          to="/library/quotes"
          icon="format_quote"
          title={t("books.quotes")}
          aside={quotes}
        />
      )}
      {rest.length > 0 && (
        <ul className="flex flex-col">
          {rest.map((b) => (
            <li key={b.id}>
              <Link
                to="/library/$bookId"
                params={{ bookId: b.id }}
                className="-mx-3 flex min-h-18 items-center gap-4 rounded-btn px-3 py-2 transition-state mouse:hover:bg-surface"
              >
                <Cover book={b} size="small" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate t-title-md">{b.title}</span>
                  <span className="truncate t-body-md text-on-surface-variant tabular-nums">
                    {[b.author, status(b)].filter(Boolean).join(", ")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </HeroScreen>
  );
}

function Cover({ book, size }: { book: BookRow; size: "small" | "large" }) {
  const url = useFileUrl(coverKey(book.id));
  const box =
    size === "large"
      ? "h-24 w-16 rounded-md landscape:h-18 landscape:w-12"
      : "h-14 w-10 rounded-sm";
  if (url) return <img src={url} alt="" className={`${box} shrink-0 object-cover`} />;
  return (
    <span className={`${box} flex shrink-0 items-center justify-center bg-world-deep`}>
      <Icon name="menu_book" size={size === "large" ? 28 : 20} />
    </span>
  );
}
