import { describe, expect, it } from "vitest";
import {
  anchorQuote,
  type Block,
  bookProgress,
  countWords,
  guessBookLang,
  marksToMarkdown,
  rangeText,
  searchBlocks,
  segments,
  sentenceAt,
  splitLong,
  trimRange,
  wordAt,
} from "./index";

const p = (x: string): Block => ({ t: "p", x });

describe("ranges", () => {
  const blocks = [p("Перший абзац."), p(" Другий, довший абзац. "), p("Третій.")];

  it("reads, trims and re-anchors a quote", () => {
    const r = { startBlock: 0, startOffset: 13, endBlock: 2, endOffset: 0 };
    const trimmed = trimRange(blocks, r);
    expect(trimmed).toEqual({ startBlock: 1, startOffset: 1, endBlock: 1, endOffset: 22 });
    expect(rangeText(blocks, trimmed as never)).toBe("Другий, довший абзац.");
    expect(trimRange([p("  ")], { startBlock: 0, startOffset: 0, endBlock: 0, endOffset: 2 })).toBe(
      null,
    );
  });

  it("finds the quote again after the text moved", () => {
    const old = { startBlock: 0, startOffset: 7, endBlock: 1, endOffset: 7 };
    const quote = "абзац.\n Другий";
    expect(anchorQuote(blocks, old, quote)).toBe(old);
    const moved = [p("Вступ"), ...blocks];
    expect(anchorQuote(moved, old, quote)).toEqual({ ...old, startBlock: 1, endBlock: 2 });
    expect(anchorQuote(moved, old, "немає")).toBeNull();
  });
});

it("splits a block by formatting and overlapping marks", () => {
  const block: Block = { t: "p", x: "один два три", m: [{ s: 5, e: 8, k: "b" }] };
  const mark = (id: string, startOffset: number, endBlock: number, endOffset: number) => ({
    id,
    startBlock: 0,
    startOffset,
    endBlock,
    endOffset,
  });
  expect(
    segments(block, 0, [mark("a", 0, 0, 6), mark("b", 5, 1, 3)]).map((s) => [
      s.text,
      s.start,
      s.kinds.join(),
      s.marks.join(),
    ]),
  ).toEqual([
    ["один ", 0, "", "a"],
    ["д", 5, "b", "a,b"],
    ["ва", 6, "b", "b"],
    [" три", 8, "", "b"],
  ]);
  expect(segments(p("далі"), 1, [mark("b", 5, 1, 3)]).map((s) => [s.text, s.marks.length])).toEqual(
    [
      ["дал", 1],
      ["і", 0],
    ],
  );
});

it("splits long sections at headings and paragraphs", () => {
  const words = (n: number) => p(Array.from({ length: n }, () => "слово").join(" "));
  const out = splitLong(
    [
      { title: "Короткий", level: 1, blocks: [words(5)] },
      {
        title: "Довгий",
        level: 1,
        blocks: [words(8), { t: "h", x: "Частина", l: 2 }, words(8), words(6)],
      },
    ],
    10,
  );
  expect(out.map((s) => [s.title, s.level, s.blocks.length])).toEqual([
    ["Короткий", 1, 1],
    ["Довгий", 1, 1],
    ["Частина", 2, 2],
    ["Довгий (3)", 2, 1],
  ]);
});

it("counts words, progress and guesses the language", () => {
  expect(countWords("Кав'ярня, м'яч і «п'ять» — 25 don't")).toBe(6);
  expect(bookProgress([10, 10], 1, [p("a b c d e"), p("x")], 1)).toBe(0.75);
  expect(guessBookLang("Це звичайний український текст із літерою ї.")).toBe("uk");
  expect(guessBookLang("Это обычный русский текст, где есть ы.")).toBe("ru");
  expect(guessBookLang("The cat was on the roof and that is all of it.")).toBe("en");
  expect(guessBookLang("12 34")).toBeNull();
});

it("searches ignoring case and apostrophe style", () => {
  const hits = searchBlocks([p("Пам’ять. А ще ПАМ'ЯТЬ."), p("ні")], "пам'ять");
  expect(hits.map((h) => [h.block, h.start, h.match])).toEqual([
    [0, 0, "Пам’ять"],
    [0, 14, "ПАМ'ЯТЬ"],
  ]);
});

it("exports marks in book order", () => {
  const mark = { startBlock: null, startOffset: null, quote: null, note: null, kind: "note" };
  const md = marksToMarkdown(
    { title: "Книга", author: "Автор" },
    ["Вступ", "Далі"],
    [
      {
        ...mark,
        section: 1,
        startBlock: 2,
        startOffset: 0,
        quote: "Раз\nдва",
        kind: "fact",
        note: "Перевірити",
      },
      { ...mark, section: 1, note: "Про розділ" },
      { ...mark, section: null, note: "Про книгу" },
    ],
    () => "Факт",
  );
  expect(md).toBe(
    "# Книга\n\nАвтор\n\nПро книгу\n\n## Далі\n\nПро розділ\n\n> Раз\n> два\n\n**Факт.** Перевірити\n",
  );
});

it("finds the word and its sentence", () => {
  const text = "It rained. “Don't give up!” she said. Then it stopped.";
  expect(wordAt(text, 14)).toEqual({ start: 12, end: 17 });
  expect(wordAt(text, 10)).toBeNull();
  expect(sentenceAt(text, 18, 22)).toBe("“Don't give up!”");
  expect(sentenceAt(text, 0, 2)).toBe("It rained.");
  const long = `${"слово ".repeat(200)}кінець`;
  expect(sentenceAt(long, 600, 605).length).toBeLessThan(340);
});
