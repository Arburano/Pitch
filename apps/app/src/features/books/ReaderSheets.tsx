import { type SearchHit, searchBlocks } from "@study/core";
import { cn, Input, SegmentedControl, Sheet } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  type BookRow,
  loadBlocks,
  patchBook,
  removeBook,
  type TocItem,
} from "../../shared/books/store";
import { useT } from "../../shared/i18n";
import { useSettings } from "../../shared/settings/store";
import { RowLink } from "../../shared/ui/Big";
import { SwitchRow } from "../../shared/ui/Switch";
import { TextButton } from "../../shared/words/WordCard";

const SCALES = [0.85, 1, 1.15, 1.3, 1.5];

/** «Вигляд»: розмір тексту й шрифт, одразу видно на сторінці. */
export function LookSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { readerScale, setReaderScale, readerFont, setReaderFont } = useSettings();
  const step = Math.max(0, SCALES.indexOf(readerScale));
  return (
    <Sheet
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={t("books.look")}
      closeLabel={t("common.close")}
      modal={false}
      size="half"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor="reader-size" className="t-title-md">
            {t("books.size")}
          </label>
          <div className="flex items-center gap-4">
            <span className="font-(family-name:--ff-read) t-body-md">А</span>
            <input
              id="reader-size"
              type="range"
              min={0}
              max={SCALES.length - 1}
              step={1}
              value={step}
              onChange={(e) => setReaderScale(SCALES[Number(e.target.value)] ?? 1)}
              className="h-11 flex-1 accent-(--c-accent)"
            />
            <span className="t-headline-lg">А</span>
          </div>
        </div>
        <SegmentedControl
          block
          label={t("books.font")}
          value={readerFont}
          onChange={setReaderFont}
          options={[
            { value: "serif", label: t("books.serif") },
            { value: "sans", label: t("books.sans") },
          ]}
        />
      </div>
    </Sheet>
  );
}

/** Зміст, пошук у книзі, цитати й налаштування книги. */
export function TocSheet({
  open,
  onClose,
  book,
  toc,
  section,
  quotes,
  onGo,
  onBook,
}: {
  open: boolean;
  onClose: () => void;
  book: BookRow;
  toc: TocItem[];
  section: number;
  quotes: number;
  onGo: (place: { section: number; block: number }) => void;
  onBook: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const current = useRef<HTMLButtonElement>(null);
  const hits = useSearch(book.id, toc, open ? query : "");
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => current.current?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={t("books.contents")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4">
        <Input
          icon="search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("books.search")}
          aria-label={t("books.search")}
        />
        {hits ? (
          <Hits hits={hits.list} done={hits.done} toc={toc} onGo={onGo} />
        ) : (
          <>
            <ul className="flex flex-col">
              {toc.map((s) => (
                <li key={s.idx}>
                  <button
                    ref={s.idx === section ? current : undefined}
                    type="button"
                    aria-current={s.idx === section ? "true" : undefined}
                    onClick={() => onGo({ section: s.idx, block: 0 })}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 rounded-md py-2 pr-3 text-left transition-state",
                      s.level > 1 ? "pl-7 t-body-lg" : "pl-3 t-title-md",
                      s.idx === section
                        ? "bg-accent text-on-accent"
                        : cn(
                            "mouse:hover:bg-surface-high",
                            s.idx < section && "text-on-surface-variant",
                          ),
                    )}
                  >
                    <span className="line-clamp-2 flex-1">{s.title}</span>
                  </button>
                </li>
              ))}
            </ul>
            <RowLink
              to={`/library/${book.id}/quotes`}
              icon="format_quote"
              title={t("books.quotes")}
              aside={quotes || undefined}
            />
            <SwitchRow
              checked={!book.aiAllowed}
              onChange={(off) => void patchBook(book.id, { aiAllowed: !off }).then(onBook)}
              label={t("books.noAi")}
              hint={t("books.noAiHint")}
            />
            <TextButton
              className="self-start"
              onClick={() => {
                if (!window.confirm(t("books.removeConfirm", { title: book.title }))) return;
                void removeBook(book.id).then(() => navigate({ to: "/library" }));
              }}
            >
              {t("books.remove")}
            </TextButton>
          </>
        )}
      </div>
    </Sheet>
  );
}

interface Found extends SearchHit {
  section: number;
}

/** Пошук по розділах один за одним: результати з'являються одразу, інтерфейс не завмирає. */
function useSearch(bookId: string, toc: readonly TocItem[], query: string) {
  const [state, setState] = useState<{ list: Found[]; done: boolean } | null>(null);
  useEffect(() => {
    if (query.trim().length < 2) {
      setState(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      const list: Found[] = [];
      for (const s of toc) {
        const blocks = await loadBlocks(bookId, s.idx).catch(() => null);
        if (!alive) return;
        const found = searchBlocks(blocks ?? [], query, 100 - list.length);
        if (found.length > 0) {
          list.push(...found.map((h) => ({ ...h, section: s.idx })));
          setState({ list: [...list], done: false });
        }
        if (list.length >= 100) break;
      }
      setState({ list, done: true });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [bookId, toc, query]);
  return state;
}

function Hits({
  hits,
  done,
  toc,
  onGo,
}: {
  hits: Found[];
  done: boolean;
  toc: TocItem[];
  onGo: (place: { section: number; block: number }) => void;
}) {
  const t = useT();
  if (hits.length === 0)
    return (
      <p className="t-body-md text-on-surface-variant">
        {done ? t("books.noHits") : t("books.searching")}
      </p>
    );
  return (
    <ul className="flex flex-col gap-1">
      {hits.map((h, i) => (
        <li key={`${h.section}:${h.block}:${h.start}`}>
          {h.section !== hits[i - 1]?.section && (
            <p className="px-3 pt-3 pb-1 t-body-md text-on-surface-variant">
              {toc[h.section]?.title}
            </p>
          )}
          <button
            type="button"
            onClick={() => onGo({ section: h.section, block: h.block })}
            className="w-full rounded-md px-3 py-2 text-left t-body-lg transition-state mouse:hover:bg-surface-high"
          >
            {h.before}
            <span className="rounded-sm bg-accent text-on-accent">{h.match}</span>
            {h.after}
          </button>
        </li>
      ))}
    </ul>
  );
}
