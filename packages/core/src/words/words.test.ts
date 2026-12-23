import { describe, expect, it } from "vitest";
import {
  coverage,
  distinctWords,
  firstNewCues,
  gapSentence,
  sameAnswer,
  type WordStatus,
  wordStatus,
} from "./index";

const status = (map: Record<string, WordStatus>) => (norm: string) => map[norm];

describe("words", () => {
  it("decides the status from cards first, then from frequency", () => {
    expect(wordStatus({ rank: 10 }, "learning", 2000)).toBe("learning");
    expect(wordStatus({ rank: 9000 }, "known", 2000)).toBe("known");
    expect(wordStatus({ rank: 10 }, undefined, 2000)).toBe("known");
    expect(wordStatus({ rank: 2001 }, undefined, 2000)).toBe("new");
    expect(wordStatus({ rank: null }, undefined, 2000)).toBe("new");
    expect(wordStatus(undefined, undefined, 2000)).toBe("other");
  });

  it("lists distinct words without numbers", () => {
    expect(distinctWords(["The cat, the 12 Cats", "CAT"])).toEqual(["the", "cat", "cats"]);
  });

  it("marks only the first cue with a new word", () => {
    const cues = ["a harbour", "the harbour", "a plain"].map((text, index) => ({
      index,
      start: index * 1000,
      text,
    }));
    expect(firstNewCues(cues, status({ harbour: "new", plain: "new", a: "known" }))).toEqual([
      0, 2000,
    ]);
  });

  it("measures how much of a text is known", () => {
    const c = coverage(
      ["John saw the harbour", "the harbour"],
      status({ john: "other", saw: "known", the: "known", harbour: "new" }),
    );
    expect(c.known).toBeCloseTo(3 / 5);
    expect(c.fresh).toEqual([{ norm: "harbour", count: 2 }]);
    expect(coverage([], () => undefined).known).toBe(1);
  });

  it("makes a gap and checks the answer", () => {
    expect(gapSentence("She Gave up early", "gave up")).toEqual({
      before: "She ",
      answer: "Gave up",
      after: " early",
    });
    expect(gapSentence("Nothing", "gave")).toBeNull();
    expect(sameAnswer("  don’t ", "Don't")).toBe(true);
    expect(sameAnswer("", "")).toBe(false);
  });
});
