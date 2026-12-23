import { useNavigate } from "@tanstack/react-router";
import type { BookRow } from "../../shared/books/store";
import { useT } from "../../shared/i18n";
import { BigLink } from "../../shared/ui/Big";
import { AddBook } from "./AddBook";

/** Книги немає, або її текст лежить на іншому пристрої — тоді можна вибрати той самий файл. */
export function MissingBook({
  title,
  hint,
  book,
  onAdded,
}: {
  title: string;
  hint: string;
  book?: BookRow;
  onAdded?: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-center gap-6 px-5 py-8">
      <div className="flex flex-col gap-2">
        <h1 className="t-display-lg-m break-words">{title}</h1>
        <p className="t-body-lg text-on-surface-variant">{hint}</p>
      </div>
      {book && (
        <AddBook
          expected={book}
          onAdded={() => (onAdded ? onAdded() : void navigate({ to: "/library" }))}
        />
      )}
      <BigLink to="/library" tone="quiet">
        {t("books.toLibrary")}
      </BigLink>
    </main>
  );
}
