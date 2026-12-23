import {
  anchorQuote,
  type Block,
  bookProgress,
  rangeText,
  readingMinutes,
  sectionWords,
  sentenceAt,
  type TextRange,
  tokenize,
  trimRange,
  wordAt,
} from "@study/core";
import { cn, Icon, IconButton, ProgressBar, Skeleton, useLayoutClass, useShell } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import {
  type CSSProperties,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { aiErrorKind } from "../../shared/ai/client";
import { ensureAi } from "../../shared/ai/consent";
import { explainPassage } from "../../shared/books/ai";
import {
  addQuote,
  type BookRow,
  getBook,
  imageKey,
  listMarks,
  loadBlocks,
  loadToc,
  patchBook,
  patchMark,
  type QuoteKind,
  saveNote,
  type TocItem,
} from "../../shared/books/store";
import type { MarkRow } from "../../shared/cards/cards";
import { type MessageKey, useT } from "../../shared/i18n";
import { useSettings } from "../../shared/settings/store";
import { useTimeLog } from "../../shared/stats/useTimeLog";
import { useUsualWpm } from "../../shared/training/reading";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { type CardWord, nextWords, WordCard } from "../../shared/words/WordCard";
import { BookBlock, type ShownMark } from "./BookText";
import { pointAt, selectedRange } from "./dom";
import { MarginNotes } from "./MarginNotes";
import { Editor, KindPicker, MarkCard } from "./MarkCard";
import { MissingBook } from "./MissingBook";
import { LookSheet, TocSheet } from "./ReaderSheets";

/** Без дотику чи прокрутки довше — людина відійшла, час читання не рахується. */
const IDLE_MS = 3 * 60_000;
const SAVE_MS = 4000;
const NO_MARKS: ShownMark[] = [];

type Panel =
  | { kind: "mark"; id: string; edit: boolean }
  | { kind: "explain"; range: TextRange; text: string | null; error: MessageKey | null }
  | { kind: "word"; block: number; start: number; end: number; word: CardWord };

type Loaded =
  | { state: "loading" }
  | { state: "none" }
  | { state: "elsewhere"; book: BookRow }
  | { state: "ready"; book: BookRow; toc: TocItem[] };

/** Книга: завантажити і показати потрібне місце. */
export function ReaderScreen({
  bookId,
  at,
}: {
  bookId: string;
  /** Відкрити саме тут (з цитат); інакше — де зупинився. */
  at?: { section: number; block: number };
}) {
  const t = useT();
  const { setNavHidden } = useShell();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  const load = useCallback(async () => {
    const book = await getBook(bookId).catch(() => null);
    if (!book) return setLoaded({ state: "none" });
    const toc = await loadToc(bookId);
    if (toc.length > 0) void patchBook(bookId, { lastReadAt: Date.now() }).catch(() => undefined);
    setLoaded(toc.length > 0 ? { state: "ready", book, toc } : { state: "elsewhere", book });
  }, [bookId]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    setNavHidden(true);
    return () => setNavHidden(false);
  }, [setNavHidden]);

  if (loaded.state === "loading")
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-5 px-6 pt-28">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (loaded.state === "none")
    return <MissingBook title={t("books.missing")} hint={t("books.missingHint")} />;
  if (loaded.state === "elsewhere")
    return (
      <MissingBook
        title={loaded.book.title}
        hint={t("books.elsewhere")}
        book={loaded.book}
        onAdded={() => void load()}
      />
    );
  return <Reader book={loaded.book} toc={loaded.toc} at={at} onBook={() => void load()} />;
}

function Reader({
  book,
  toc,
  at,
  onBook,
}: {
  book: BookRow;
  toc: TocItem[];
  at?: { section: number; block: number };
  onBook: () => void;
}) {
  const t = useT();
  const wpm = useUsualWpm();
  const navigate = useNavigate();
  const layout = useLayoutClass();
  const wide = layout === "expanded";
  const side = layout === "compact-landscape" || layout === "medium";
  const scale = useSettings((s) => s.readerScale);
  const font = useSettings((s) => s.readerFont);

  const clamp = (n: number) => Math.min(toc.length - 1, Math.max(0, n));
  const [place, setPlace] = useState(() => ({
    section: clamp(at?.section ?? book.positionSection),
    block: at?.block ?? book.positionBlock,
  }));
  const { section } = place;
  const [blocks, setBlocks] = useState<{ section: number; list: Block[] } | null>(null);
  const [marks, setMarks] = useState<MarkRow[]>([]);
  const [top, setTop] = useState(place.block);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [selection, setSelection] = useState<TextRange | null>(null);
  const [sheet, setSheet] = useState<"look" | "toc" | null>(null);
  const [failed, setFailed] = useState(false);
  const article = useRef<HTMLElement>(null);
  const activeAt = useRef(Date.now());

  const sizes = useMemo(() => toc.map((s) => s.words), [toc]);
  const list = blocks?.section === section ? blocks.list : null;

  // ── Розділ і позначки ──
  useEffect(() => {
    let alive = true;
    loadBlocks(book.id, section)
      .then((b) => alive && setBlocks({ section, list: b ?? [] }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [book.id, section]);
  const refreshMarks = useCallback(async () => {
    setMarks(await listMarks(book.id));
  }, [book.id]);
  useEffect(() => void refreshMarks().catch(() => setFailed(true)), [refreshMarks]);

  // Після розділу — на своє місце. До першого кадру, щоб текст не стрибав.
  useLayoutEffect(() => {
    if (!list) return;
    const target =
      place.block > 0
        ? article.current?.querySelector<HTMLElement>(`[data-b="${place.block}"]`)
        : null;
    if (target) target.scrollIntoView({ block: "start" });
    else window.scrollTo(0, 0);
    setTop(place.block);
  }, [list, place]);

  const go = useCallback((next: { section: number; block: number }) => {
    setPanel(null);
    setSheet(null);
    setPlace(next);
  }, []);

  // ── Позиція ──
  const position = useRef({ section, block: top });
  position.current = { section, block: top };
  const save = useCallback(
    async (finished?: boolean) => {
      const p = position.current;
      if (!list) return;
      await patchBook(book.id, {
        positionSection: p.section,
        positionBlock: p.block,
        progress: finished ? 1 : bookProgress(sizes, p.section, list, p.block),
        lastReadAt: Date.now(),
        ...(finished === undefined ? {} : { finished }),
      }).catch(() => undefined);
    },
    [book.id, list, sizes],
  );
  const saveRef = useRef(save);
  saveRef.current = save;
  // biome-ignore lint/correctness/useExhaustiveDependencies: зберігаємо через паузу після кожної зміни місця
  useEffect(() => {
    const timer = setTimeout(() => void saveRef.current(), SAVE_MS);
    return () => clearTimeout(timer);
  }, [section, top]);
  useEffect(() => {
    const leave = () => document.visibilityState === "hidden" && void saveRef.current();
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      void saveRef.current();
    };
  }, []);

  const [bar, setBar] = useState(false);
  useEffect(() => {
    let frame = 0;
    let lastY = window.scrollY;
    const measure = () => {
      frame = 0;
      const y = window.scrollY;
      if (Math.abs(y - lastY) > 6) setBar(y < lastY && y > 160);
      lastY = y;
      const els = article.current?.querySelectorAll<HTMLElement>("[data-b]");
      if (!els?.length) return;
      // Перший блок, що не сховався за верхнім краєм.
      let lo = 0;
      let hi = els.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((els[mid]?.getBoundingClientRect().bottom ?? 0) > 72) hi = mid;
        else lo = mid + 1;
      }
      setTop(Number(els[lo]?.dataset.b ?? 0));
    };
    const onScroll = () => {
      activeAt.current = Date.now();
      frame ||= requestAnimationFrame(measure);
    };
    const onTouch = () => {
      activeAt.current = Date.now();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointerdown", onTouch, { passive: true });
    window.addEventListener("keydown", onTouch);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", onTouch);
      window.removeEventListener("keydown", onTouch);
    };
  }, []);
  useTimeLog(
    "reading",
    book.id,
    true,
    () => document.visibilityState === "visible" && Date.now() - activeAt.current < IDLE_MS,
  );

  // ── Виділення ──
  useEffect(() => {
    let timer = 0;
    const onSelection = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const el = article.current;
        const range = el && list ? selectedRange(el) : null;
        const trimmed = range && list ? trimRange(list, range) : null;
        setSelection(trimmed);
        if (trimmed) setPanel(null);
      }, 220);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, [list]);

  const quote = useCallback(
    async (range: TextRange, kind: QuoteKind, edit: boolean, note?: string | null) => {
      if (!list) return;
      try {
        const row = await addQuote(book.id, section, range, rangeText(list, range), kind);
        if (note) await patchMark(row.id, { note });
        getSelection()?.removeAllRanges();
        setSelection(null);
        await refreshMarks();
        setPanel({ kind: "mark", id: row.id, edit });
      } catch {
        setFailed(true);
      }
    },
    [book.id, list, refreshMarks, section],
  );

  const learning = book.lang !== null && book.lang !== "uk" && book.lang !== "ru";
  function openWord(block: number, offset: number) {
    const text = list?.[block]?.x ?? "";
    const found = wordAt(text, offset);
    if (!found) return setPanel(null);
    const token = tokenize(text.slice(found.start, found.end))[0];
    if (!token) return;
    setPanel({
      kind: "word",
      block,
      ...found,
      word: {
        text: token.text,
        norm: token.norm,
        next: nextWords(text.slice(found.start, found.end + 60), 0),
        lang: book.lang ?? "en",
      },
    });
  }
  async function explain(range: TextRange) {
    if (!list || !(await ensureAi())) return;
    getSelection()?.removeAllRanges();
    setSelection(null);
    setPanel({ kind: "explain", range, text: null, error: null });
    const show = (text: string | null, error: MessageKey | null) =>
      setPanel((p) => (p?.kind === "explain" && p.range === range ? { ...p, text, error } : p));
    try {
      const around = list
        .slice(Math.max(0, range.startBlock - 1), range.endBlock + 2)
        .map((b) => (b.t === "img" ? "" : b.x))
        .join("\n");
      show(await explainPassage(rangeText(list, range), around, learning), null);
    } catch (e) {
      show(null, `ai.errors.${aiErrorKind(e)}`);
    }
  }
  function onTap(e: MouseEvent) {
    if (getSelection()?.isCollapsed === false) return;
    const mark = (e.target as Element).closest<HTMLElement>("[data-mark]");
    if (mark?.dataset.mark) return setPanel({ kind: "mark", id: mark.dataset.mark, edit: false });
    const point = learning ? pointAt(e.clientX, e.clientY) : null;
    if (point) openWord(point.block, point.offset);
    else setPanel(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement).closest("input, textarea")) return;
      setPanel(null);
      getSelection()?.removeAllRanges();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── Що намалювати ──
  const here = useMemo(() => marks.filter((m) => m.section === section), [marks, section]);
  const anchored = useMemo(() => {
    if (!list) return [];
    return here.flatMap((m): ShownMark[] => {
      if (m.quote === null || m.startBlock === null || m.kind === "note") return [];
      const range = anchorQuote(
        list,
        {
          startBlock: m.startBlock,
          startOffset: m.startOffset ?? 0,
          endBlock: m.endBlock ?? m.startBlock,
          endOffset: m.endOffset ?? 0,
        },
        m.quote,
      );
      return range ? [{ ...range, id: m.id, kind: m.kind, hasNote: Boolean(m.note) }] : [];
    });
  }, [here, list]);
  const byBlock = useMemo(() => {
    const map = new Map<number, ShownMark[]>();
    // Слово чи речення, до якого зараз відкрита картка.
    const range =
      panel?.kind === "word"
        ? {
            startBlock: panel.block,
            endBlock: panel.block,
            startOffset: panel.start,
            endOffset: panel.end,
          }
        : panel?.kind === "explain"
          ? panel.range
          : null;
    const picked: ShownMark[] = range ? [{ ...range, id: "picked", kind: "picked" }] : [];
    for (const m of [...anchored, ...picked])
      for (let i = m.startBlock; i <= m.endBlock; i++) map.set(i, [...(map.get(i) ?? []), m]);
    return map;
  }, [anchored, panel]);
  const imageUrl = useCallback((src: string) => imageKey(book.id, src), [book.id]);

  const info = toc[section];
  const next = toc[section + 1];
  const words = list ? sectionWords(list.slice(top)) : (info?.words ?? 0);
  const progress = list ? bookProgress(sizes, section, list, top) : book.progress;
  const openMark = panel?.kind === "mark" ? marks.find((m) => m.id === panel.id) : undefined;
  const sectionNote = here.find((m) => m.quote === null);
  const oneWord = useMemo(() => {
    if (!selection || !list || !learning || selection.startBlock !== selection.endBlock)
      return null;
    const text = rangeText(list, selection);
    return tokenize(text).length === 1 ? selection : null;
  }, [selection, list, learning]);

  const card =
    openMark && panel?.kind === "mark" ? (
      <MarkCard
        key={openMark.id}
        mark={openMark}
        startEditing={panel.edit}
        ai={book.aiAllowed}
        onChanged={refreshMarks}
        onClose={() => setPanel(null)}
      />
    ) : panel?.kind === "word" ? (
      <WordCard
        word={panel.word}
        context={() => ({
          surface: panel.word.text,
          sentence: sentenceAt(list?.[panel.block]?.x ?? "", panel.start, panel.end),
          sourceKind: "book",
          sourceId: book.id,
          sourceTitle: book.title,
        })}
        onClose={() => setPanel(null)}
        ai={book.aiAllowed}
      />
    ) : panel?.kind === "explain" ? (
      <Explanation
        text={panel.text}
        error={panel.error}
        onClose={() => setPanel(null)}
        onSave={() => void quote(panel.range, "thought", false, panel.text)}
      />
    ) : null;

  const tools = selection && (
    <div className="flex flex-col gap-3 rounded-lg bg-surface-high p-3.5">
      <KindPicker value={null} onPick={(kind) => void quote(selection, kind, false)} />
      <div className="flex gap-2">
        <BigButton
          tone="quiet"
          icon="edit_note"
          className="min-h-11 flex-1 rounded-md bg-surface-highest py-2"
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void quote(selection, "thought", true)}
        >
          {t("books.addNote")}
        </BigButton>
        {book.aiAllowed && (
          <BigButton
            tone="quiet"
            icon="lightbulb"
            className="min-h-11 flex-1 rounded-md bg-surface-highest py-2"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void explain(selection)}
          >
            {t("books.explain")}
          </BigButton>
        )}
        {oneWord && (
          <BigButton
            tone="quiet"
            icon="dictionary"
            className="min-h-11 flex-1 rounded-md bg-surface-highest py-2"
            onClick={() => {
              const { startBlock, startOffset } = oneWord;
              getSelection()?.removeAllRanges();
              setSelection(null);
              openWord(startBlock, startOffset + 1);
            }}
          >
            {t("books.word")}
          </BigButton>
        )}
      </div>
    </div>
  );

  const icons = (
    <>
      <IconButton icon="text_fields" label={t("books.look")} onClick={() => setSheet("look")} />
      <IconButton icon="toc" label={t("books.contents")} onClick={() => setSheet("toc")} />
    </>
  );
  const style = {
    "--reader-scale": scale,
    "--reader-ff": font === "sans" ? "var(--ff-ui)" : "var(--ff-read)",
  } as CSSProperties;

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="sticky top-0 z-20 h-0">
        <div
          inert={!bar}
          className={cn(
            "flex items-center gap-1 bg-world-deep px-3 pt-[calc(6px+var(--safe-top))] pb-1.5 transition-transform duration-200",
            !bar && "-translate-y-full",
          )}
        >
          <IconLink to="/library" icon="arrow_back" label={t("common.back")} />
          <span className="min-w-0 flex-1 truncate t-title-md">{info?.title}</span>
          {icons}
        </div>
      </div>
      <header className="rounded-b-xl bg-world-deep px-3 pt-[calc(10px+var(--safe-top))] pb-6">
        <div className="flex items-center gap-1">
          <IconLink to="/library" icon="arrow_back" label={t("common.back")} />
          <span className="min-w-0 flex-1 truncate text-center t-body-md opacity-80">
            {book.title}
          </span>
          {icons}
        </div>
        <h1
          className={cn(
            "mx-auto w-full pt-3 break-words",
            wide
              ? "max-w-[1096px] pr-[380px] pl-9 t-display-lg"
              : "max-w-[704px] px-3 t-headline-lg-m",
          )}
        >
          {info?.title}
        </h1>
      </header>

      <div
        className={cn(
          "mx-auto grid w-full flex-1",
          wide
            ? "max-w-[1120px] grid-cols-[minmax(0,680px)_minmax(280px,1fr)] gap-12 px-6"
            : side && card
              ? "grid-cols-[minmax(0,1fr)_320px] gap-2 pr-[calc(12px+var(--safe-right))]"
              : "grid-cols-1",
        )}
      >
        <main className="mx-auto w-full max-w-[728px] px-6 pt-7 pb-10">
          {failed && (
            <p className="pb-4 t-body-md text-error" role="alert">
              {t("books.saveFailed")}
            </p>
          )}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: слово й цитату відкриває також виділення з клавіатури */}
          <article
            ref={article}
            style={style}
            onClick={onTap}
            className="selection:bg-accent selection:text-on-accent"
          >
            {list?.map((block, i) =>
              // Заголовок розділу вже стоїть у шапці.
              i === 0 && block.t === "h" && sameTitle(block.x, info?.title) ? null : (
                <BookBlock
                  // biome-ignore lint/suspicious/noArrayIndexKey: блоки розділу не міняють місця
                  key={i}
                  block={block}
                  index={i}
                  marks={byBlock.get(i) ?? NO_MARKS}
                  imageUrl={imageUrl}
                  lang={book.lang ?? undefined}
                />
              ),
            )}
          </article>
          {list && (
            <SectionEnd
              key={section}
              bookId={book.id}
              section={section}
              ai={book.aiAllowed}
              note={sectionNote}
              onSaveNote={async (text) => {
                await saveNote(book.id, section, text, sectionNote);
                await refreshMarks();
              }}
              next={next}
              onNext={() => go({ section: section + 1, block: 0 })}
              onFinish={() =>
                void save(true)
                  .then(() => navigate({ to: "/library" }))
                  .catch(() => undefined)
              }
            />
          )}
        </main>
        {wide && (
          <MarginNotes
            article={article}
            marks={anchored}
            rows={here}
            anchor={
              panel?.kind === "word" || panel?.kind === "explain"
                ? "picked"
                : panel?.kind === "mark"
                  ? panel.id
                  : null
            }
            active={card}
            onOpen={(id) => setPanel({ kind: "mark", id, edit: false })}
            layoutKey={`${section}|${scale}|${font}|${list?.length ?? 0}`}
          />
        )}
        {side && card && (
          <aside className="sticky top-0 max-h-[calc(100dvh-52px)] self-start overflow-y-auto py-3">
            {card}
          </aside>
        )}
      </div>

      <footer className="sticky bottom-0 z-10 bg-bg">
        {!wide && !side && (card || tools) && (
          <div className="absolute inset-x-3.5 bottom-full max-h-[60dvh] overflow-y-auto rounded-lg pb-1">
            {card ?? tools}
          </div>
        )}
        {(wide || side) && tools && (
          <div className="absolute bottom-full left-1/2 w-[min(460px,92vw)] -translate-x-1/2 pb-2">
            {tools}
          </div>
        )}
        <div
          className={cn(
            "mx-auto flex w-full items-center gap-3 px-6 pt-3 pb-[calc(14px+var(--safe-bottom))] t-body-md text-on-surface-variant tabular-nums",
            wide ? "max-w-[1120px] pr-[404px] pl-12" : "max-w-[728px]",
          )}
        >
          <span>{Math.round(progress * 100)}%</span>
          <div className="flex-1">
            <ProgressBar value={progress} label={t("books.progress")} />
          </div>
          <span>
            {t(wide ? "books.leftInSection" : "books.left", { count: readingMinutes(words, wpm) })}
          </span>
        </div>
      </footer>

      <LookSheet open={sheet === "look"} onClose={() => setSheet(null)} />
      <TocSheet
        open={sheet === "toc"}
        onClose={() => setSheet(null)}
        book={book}
        toc={toc}
        section={section}
        quotes={marks.length}
        onGo={go}
        onBook={onBook}
      />
    </div>
  );
}

function Explanation({
  text,
  error,
  onClose,
  onSave,
}: {
  text: string | null;
  error: MessageKey | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const t = useT();
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 t-title-lg">{t("books.explanation")}</h3>
        <IconButton icon="close" label={t("common.close")} onClick={onClose} />
      </div>
      {error ? (
        <p className="t-body-md text-error" role="alert">
          {t(error)}
        </p>
      ) : text === null ? (
        <>
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </>
      ) : (
        <>
          <p className="whitespace-pre-line t-body-lg">{text}</p>
          <BigButton tone="quiet" onClick={onSave}>
            {t("books.toNote")}
          </BigButton>
        </>
      )}
    </section>
  );
}

const sameTitle = (a: string, b: string | undefined) =>
  b !== undefined && a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

function SectionEnd({
  bookId,
  section,
  ai,
  note,
  onSaveNote,
  next,
  onNext,
  onFinish,
}: {
  bookId: string;
  section: number;
  ai: boolean;
  note: MarkRow | undefined;
  onSaveNote: (text: string) => Promise<void>;
  next: TocItem | undefined;
  onNext: () => void;
  onFinish: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4 pt-6">
      {draft !== null ? (
        <Editor
          label={t("books.sectionNote")}
          value={draft}
          onChange={setDraft}
          onSave={() => void onSaveNote(draft).then(() => setDraft(null))}
          onCancel={() => setDraft(null)}
        />
      ) : note ? (
        <button
          type="button"
          onClick={() => setDraft(note.note ?? "")}
          className="flex items-start gap-3 rounded-lg bg-surface p-4 text-left transition-state mouse:hover:bg-surface-high"
        >
          <Icon name="edit_note" size={24} className="text-accent" />
          <span className="min-w-0 flex-1 whitespace-pre-line t-body-lg">{note.note}</span>
        </button>
      ) : (
        <BigButton tone="quiet" icon="edit_note" onClick={() => setDraft("")}>
          {t("books.sectionNote")}
        </BigButton>
      )}
      <div className={cn("grid gap-3", ai && "grid-cols-2")}>
        <BigLink to={`/library/${bookId}/recall/${section}`} tone="quiet">
          {t("books.recall")}
        </BigLink>
        {ai && (
          <BigLink to={`/library/${bookId}/study/${section}`} tone="quiet">
            {t("books.study")}
          </BigLink>
        )}
      </div>
      <BigButton onClick={next ? onNext : onFinish}>
        <span className="line-clamp-2">
          {next ? t("books.next", { title: next.title }) : t("books.finish")}
        </span>
      </BigButton>
    </div>
  );
}
