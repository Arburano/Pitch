import { type Block, type Segment, segments, type TextRange } from "@study/core";
import { cn } from "@study/ui";
import { memo } from "react";
import type { QuoteKind } from "../../shared/books/store";
import { useFileUrl } from "../../shared/data/useFileUrl";

export interface ShownMark extends TextRange {
  id: string;
  /** `picked` — слово, яке щойно торкнули. */
  kind: QuoteKind | "picked";
  hasNote?: boolean;
}

export const MARK_BG: Record<QuoteKind, string> = {
  thought: "bg-mark-thought",
  fact: "bg-mark-fact",
  term: "bg-mark-term",
  question: "bg-mark-question",
};

const TAG = { p: "p", li: "div", quote: "blockquote", code: "pre", h: "h2" } as const;

/** Один блок книги. memo: виділення чи прокрутка не перемальовують увесь розділ. */
export const BookBlock = memo(function BookBlock({
  block,
  index,
  marks,
  imageUrl,
  lang,
}: {
  block: Block;
  index: number;
  /** Лише виділення цього блока; той самий масив, поки вони не змінились. */
  marks: readonly ShownMark[];
  imageUrl: (src: string) => string;
  lang: string | undefined;
}) {
  if (block.t === "hr")
    return (
      <div data-b={index} className="py-6 text-center text-on-surface-muted" aria-hidden="true" />
    );
  if (block.t === "img")
    return <BookImage index={index} file={imageUrl(block.src)} alt={block.x} />;
  const Tag = TAG[block.t];
  return (
    <Tag
      data-b={index}
      lang={lang}
      className={cn(
        "scroll-mt-20 whitespace-pre-line break-words",
        block.t === "p" && "mb-[0.95em] t-book",
        block.t === "li" &&
          "relative mb-[0.5em] pl-6 t-book before:absolute before:left-1.5 before:text-on-surface-muted before:content-['•']",
        block.t === "quote" && "mb-[0.95em] pl-6 t-book text-on-surface-variant italic",
        block.t === "code" &&
          "mb-[1.2em] overflow-x-auto rounded-md bg-surface p-4 font-mono t-body-md whitespace-pre",
        block.t === "h" && (block.l <= 1 ? "mt-8 mb-5 t-headline-lg-m" : "mt-7 mb-4 t-title-lg"),
      )}
    >
      {segments(block, index, marks).map((s) => (
        <Piece key={s.start} segment={s} marks={marks} />
      ))}
    </Tag>
  );
});

function Piece({ segment: s, marks }: { segment: Segment; marks: readonly ShownMark[] }) {
  const top = marks.find((m) => m.id === s.marks.at(-1));
  const format = cn(
    s.kinds.includes("b") && "font-semibold",
    s.kinds.includes("i") && "italic",
    s.kinds.includes("code") && "rounded-sm bg-surface px-1 font-mono",
    s.kinds.includes("sup") && "align-super text-[0.7em]",
  );
  if (!top) return format ? <span className={format}>{s.text}</span> : s.text;
  if (top.kind === "picked")
    return <span className={cn(format, "rounded-sm bg-accent text-on-accent")}>{s.text}</span>;
  return (
    <mark
      data-mark={top.id}
      className={cn(
        format,
        "cursor-pointer box-decoration-clone rounded-[3px] py-[0.1em] text-on-mark",
        MARK_BG[top.kind],
      )}
    >
      {s.text}
    </mark>
  );
}

function BookImage({ index, file, alt }: { index: number; file: string; alt: string }) {
  const url = useFileUrl(file);
  return (
    <figure data-b={index} className="mb-6 flex scroll-mt-20 flex-col gap-2">
      {url && (
        <img
          src={url}
          alt={alt}
          className="mx-auto max-h-[70dvh] max-w-full rounded-md object-contain"
        />
      )}
    </figure>
  );
}
