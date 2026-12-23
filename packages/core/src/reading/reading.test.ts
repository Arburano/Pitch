import { describe, expect, it } from "vitest";
import type { Block } from "../books";
import { createRng } from "../training/random";
import {
  bestWpm,
  nextPassage,
  nextWpm,
  pacedWords,
  parseQuestions,
  passageWords,
  pickPassage,
  READING_TEXTS,
  type ReadingResult,
  shuffleQuestion,
  usualWpm,
  wordGroups,
} from "./index";

const r = (over: Partial<ReadingResult>): ReadingResult => ({
  mode: "guide",
  wpm: 200,
  correct: 4,
  total: 4,
  sourceId: null,
  at: 1,
  ...over,
});

describe("вбудовані тексти", () => {
  const all = [...READING_TEXTS.uk, ...READING_TEXTS.en];
  it("чотири абзаци, чотири питання, різні варіанти", () => {
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(p.paragraphs).toHaveLength(4);
      expect(p.questions.map((q) => q.paragraph)).toEqual([0, 1, 2, 3]);
      for (const q of p.questions) expect(new Set(q.options).size).toBe(4);
      expect(passageWords(p)).toBeGreaterThan(120);
      expect(passageWords(p)).toBeLessThan(260);
    }
  });
});

describe("швидкість", () => {
  it("рекорд — лише з розумінням від 75% і за першим прочитанням", () => {
    const attempts = [
      r({ wpm: 250, sourceId: "a", at: 1 }),
      r({ wpm: 400, correct: 2, sourceId: "b", at: 2 }),
      r({ wpm: 500, sourceId: "a", at: 3 }),
      r({ wpm: 300, correct: 3, sourceId: "c", at: 4 }),
    ];
    expect(bestWpm(attempts, "guide")).toBe(300);
    expect(bestWpm(attempts, "rsvp")).toBeUndefined();
  });

  it("наступна швидкість росте або падає на десяту", () => {
    expect(nextWpm([], "guide")).toBe(180);
    expect(nextWpm([r({ mode: "normal", wpm: 212 })], "guide")).toBe(210);
    expect(nextWpm([r({ wpm: 200 })], "guide")).toBe(220);
    expect(nextWpm([r({ wpm: 200, correct: 2 })], "guide")).toBe(180);
    expect(nextWpm([r({ wpm: 900 })], "guide")).toBe(900);
  });

  it("звична швидкість — середина останніх п'яти", () => {
    const wpm = [100, 200, 210, 220, 230, 900];
    expect(usualWpm(wpm.map((w, i) => r({ mode: "normal", wpm: w, at: i })))).toBe(220);
    expect(usualWpm([])).toBeUndefined();
  });
});

describe("показ", () => {
  it("весь текст триває рівно стільки, скільки обіцяє швидкість", () => {
    const words = pacedWords(["Раз, два три.", "Чотири довжелезнеслово"], 60);
    expect(words.map((w) => w.paragraph)).toEqual([0, 0, 0, 1, 1]);
    expect(words.reduce((s, w) => s + w.ms, 0)).toBeCloseTo(5000);
    expect((words[2]?.ms ?? 0) > (words[1]?.ms ?? 0)).toBe(true);
  });

  it("групи не перетинають розділовий знак і абзац та покривають усі слова", () => {
    const words = pacedWords(["Він ішов додому, бо вже темніло", "Новий абзац"], 200);
    const groups = wordGroups(words);
    expect(
      groups.map((g) =>
        words
          .slice(g.start, g.end)
          .map((w) => w.text)
          .join(" "),
      ),
    ).toEqual(["Він ішов додому,", "бо вже темніло", "Новий абзац"]);
    for (const p of READING_TEXTS.uk) {
      const w = pacedWords(p.paragraphs, 200);
      const g = wordGroups(w);
      expect(g.at(-1)?.end).toBe(w.length);
      expect(g.every((x, i) => x.start === (g[i - 1]?.end ?? 0) && x.end - x.start <= 4)).toBe(
        true,
      );
    }
  });
});

describe("тексти і питання", () => {
  it("спершу нечитані, потім найдавніший", () => {
    const texts = [{ id: "a" }, { id: "b" }];
    expect(nextPassage(texts, [r({ sourceId: "a", at: 5 })])).toEqual({
      passage: { id: "b" },
      seen: false,
    });
    const both = [r({ sourceId: "a", at: 5 }), r({ sourceId: "b", at: 9 })];
    expect(nextPassage(texts, both)).toEqual({ passage: { id: "a" }, seen: true });
  });

  it("перемішує варіанти, не гублячи відповіді", () => {
    const q = { q: "?", options: ["так", "ні", "може", "хтозна"], answer: 0, paragraph: 0 };
    for (let i = 0; i < 20; i++) {
      const s = shuffleQuestion(createRng(i), q);
      expect(s.options[s.answer]).toBe("так");
    }
  });

  it("уривок — суцільний текст без заголовків", () => {
    const p = (n: number): Block => ({ t: "p", x: Array(n).fill("слово").join(" ") });
    const blocks: Block[] = [{ t: "h", x: "Заголовок", l: 1 }, p(100), p(100), p(30)];
    const got = pickPassage(createRng(1), blocks);
    expect(got?.start).toBe(1);
    expect(got?.paragraphs).toHaveLength(2);
    expect(pickPassage(createRng(1), [p(50)])).toBeNull();
  });

  it("відкидає зіпсовані питання моделі", () => {
    const good = { q: "Що?", options: ["а", "б", "в", "г"], answer: 2, p: 1 };
    expect(
      parseQuestions(
        [
          good,
          { ...good, options: ["а", "а", "в", "г"] },
          { ...good, answer: 4 },
          { ...good, p: 9 },
          null,
        ],
        4,
      ),
    ).toEqual([{ q: "Що?", options: ["а", "б", "в", "г"], answer: 2, paragraph: 1 }]);
    expect(parseQuestions("ні", 4)).toEqual([]);
  });
});
