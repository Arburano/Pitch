import { BOOK_ACCEPT } from "@study/books";
import { ProgressBar } from "@study/ui";
import { useRef, useState } from "react";
import { type AddBookError, AddBookFailure, addBook, type BookRow } from "../../shared/books/store";
import { type MessageKey, useT } from "../../shared/i18n";
import { FilePick } from "../../shared/ui/FilePick";

const ERRORS: Record<AddBookError, MessageKey> = {
  drm: "books.errors.drm",
  empty: "books.errors.empty",
  format: "books.errors.format",
  save: "books.errors.save",
  other: "books.errors.otherFile",
};

/** Додати книги з файлів: по черзі, з поступом і зрозумілою помилкою для кожної. */
export function AddBook({
  expected,
  onAdded,
}: {
  expected?: BookRow;
  /** Усе додано: id останньої і скільки їх було. */
  onAdded: (id: string, count: number) => void;
}) {
  const t = useT();
  const queue = useRef<File[]>([]);
  const running = useRef(false);
  const [busy, setBusy] = useState<{ name: string; part: number } | null>(null);
  const [errors, setErrors] = useState<{ name: string; key: MessageKey }[]>([]);

  async function run() {
    if (running.current) return;
    running.current = true;
    setErrors([]);
    let last: string | null = null;
    let count = 0;
    for (let file = queue.current.shift(); file; file = queue.current.shift()) {
      const { name } = file;
      setBusy({ name, part: 0 });
      try {
        last = await addBook(file, {
          expected,
          pageLabel: (from, to) => t("books.pages", { from, to }),
          onProgress: (part) => setBusy({ name, part }),
        });
        count++;
      } catch (e) {
        const key = ERRORS[e instanceof AddBookFailure ? e.reason : "format"];
        setErrors((list) => [...list, { name, key }]);
      }
    }
    running.current = false;
    setBusy(null);
    if (last) onAdded(last, count);
  }

  return (
    <div className="flex flex-col gap-3">
      {busy ? (
        <div className="flex min-h-16 flex-col justify-center gap-2.5 rounded-btn bg-surface px-4.5 py-3">
          <span className="truncate t-title-md">{t("books.adding", { name: busy.name })}</span>
          <ProgressBar value={busy.part} label={busy.name} />
        </div>
      ) : (
        <FilePick
          accept={BOOK_ACCEPT}
          icon="add"
          multiple={!expected}
          onFile={(f) => {
            queue.current.push(f);
            void run();
          }}
        >
          {t(expected ? "books.pickSame" : "books.add")}
        </FilePick>
      )}
      {errors.map((e) => (
        <p key={e.name} className="t-body-md text-error" role="alert">
          {e.name}: {t(e.key)}
        </p>
      ))}
    </div>
  );
}
