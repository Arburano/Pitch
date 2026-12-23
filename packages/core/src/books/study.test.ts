import { expect, it } from "vitest";
import type { Block } from "./index";
import { numberedText, parseChapterStudy, parseRecall } from "./study";

const blocks: Block[] = [
  { t: "h", x: "Розділ", l: 1 },
  { t: "p", x: "Пам’ять росте там, де їй доводиться працювати." },
  { t: "img", src: "a", x: "підпис" },
  { t: "p", x: "Проміжок між повтореннями\nмає рости." },
];

it("numbers paragraphs for the model", () => {
  expect(numberedText(blocks)).toBe(
    "[0] Розділ\n[1] Пам’ять росте там, де їй доводиться працювати.\n[3] Проміжок між повтореннями має рости.",
  );
});

it("keeps only what is grounded in the text", () => {
  const study = parseChapterStudy(
    {
      theses: [
        {
          claim: "Зусилля потрібне",
          question: "Коли росте пам'ять?",
          p: 1,
          quote: "Пам'ять росте там",
        },
        { claim: "Не той абзац", question: "", p: 0, quote: "повтореннями має рости" },
        { claim: "Вигадка", question: "?", p: 1, quote: "мозок працює на 10 відсотків" },
        { claim: "Без уривка", p: 1 },
      ],
      weak: [{ text: "", p: 1, quote: "Пам'ять росте там" }],
      terms: [{ term: "Проміжок", meaning: "час", p: 3, quote: "проміжок між повтореннями" }],
    },
    blocks,
  );
  expect(study.theses.map((t) => [t.claim, t.block])).toEqual([
    ["Зусилля потрібне", 1],
    ["Не той абзац", 3],
  ]);
  expect(study.weak).toEqual([]);
  expect(study.terms[0]?.block).toBe(3);
  expect(parseChapterStudy({ theses: "x" }, blocks)).toEqual({ theses: [], weak: [], terms: [] });
});

it("treats unmentioned theses as missed", () => {
  expect(parseRecall({ items: [{ n: 2, covered: true, note: " добре " }] }, 3)).toEqual([
    { covered: false, note: "" },
    { covered: true, note: "добре" },
    { covered: false, note: "" },
  ]);
});
