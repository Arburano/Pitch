import { describe, expect, it } from "vitest";
import { gapTasks, parseLyrics, parseSongNotes, songFromFileName } from "./index";

// Рядки — власні, не з чужих пісень.
describe("parseLyrics", () => {
  it("reads LRC with tags, repeated stamps, gaps and offset", () => {
    const { lines, ...meta } = parseLyrics(
      [
        "[ti:Tin Boat]",
        "[ar:Nobody]",
        "[offset:100]",
        "[00:10.50][00:30.50]Row the tin boat home",
        "[00:14.00]<00:14.00>Row <00:14.80>slowly",
        "[00:18.00]",
        "[00:34.5]Good night",
      ].join("\r\n"),
    );
    expect(meta).toEqual({ timed: true, title: "Tin Boat", artist: "Nobody" });
    expect(lines).toEqual([
      { index: 0, start: 10_400, end: 13_900, text: "Row the tin boat home" },
      { index: 1, start: 13_900, end: 17_900, text: "Row slowly" },
      { index: 2, start: 30_400, end: 34_400, text: "Row the tin boat home" },
      { index: 3, start: 34_400, end: 40_400, text: "Good night" },
    ]);
  });

  it("falls back to SRT and to plain lines", () => {
    expect(parseLyrics("1\n00:00:01,000 --> 00:00:02,000\nHi there\n").timed).toBe(true);
    expect(parseLyrics("[Chorus]\nRow  home\n\nRow slowly")).toEqual({
      timed: false,
      lines: [
        { index: 0, start: 0, end: 0, text: "Row home" },
        { index: 1, start: 0, end: 0, text: "Row slowly" },
      ],
    });
  });
});

it("guesses artist and title from a file name", () => {
  expect(songFromFileName("03. Some Band - Tin Boat (Official Video).mp3")).toEqual({
    artist: "Some Band",
    title: "Tin Boat",
  });
  expect(songFromFileName("tin_boat.flac")).toEqual({ artist: "", title: "tin boat" });
});

describe("gapTasks", () => {
  const status = (w: string) =>
    w === "harbor" ? ("learning" as const) : w === "tin" ? ("new" as const) : ("known" as const);
  it("hides the most useful word once per distinct line, in song order", () => {
    const lines = ["Row the tin boat", "To the harbor, now", "Row the tin boat", "Oh no"].map(
      (text) => ({ text }),
    );
    expect(gapTasks(lines, status)).toEqual([
      { line: 0, before: "Row the ", answer: "tin", after: " boat" },
      { line: 1, before: "To the ", answer: "harbor", after: ", now" },
    ]);
    expect(gapTasks(lines, status, 1)).toMatchObject([{ answer: "harbor" }]);
  });
});

describe("parseSongNotes", () => {
  it("drops invented expressions and rejects a wrong line count", () => {
    const json = {
      lines: [
        {
          translation: "Греби додому",
          expressions: [
            { text: "row home", meaning: "греби додому", note: "" },
            { text: "give up", meaning: "здатися" },
          ],
        },
      ],
    };
    expect(parseSongNotes(json, ["Row home"])).toEqual([
      {
        translation: "Греби додому",
        expressions: [{ text: "row home", meaning: "греби додому", note: "" }],
      },
    ]);
    expect(parseSongNotes(json, ["Row home", "Again"])).toBeNull();
    expect(parseSongNotes(null, [])).toBeNull();
  });
});
