import { describe, expect, it } from "vitest";
import { hasSpeech, parseVtt, toVtt, vttToText } from "./vtt";

const sample = `WEBVTT

00:00:01.000 --> 00:00:02.500
<c>Hello</c> &amp; welcome

00:00:02.500 --> 00:00:04.000
Hello &amp; welcome
to the show

1:00:10,000 --> 1:00:11,000
After a pause
`;

describe("vtt", () => {
  it("parses cues, strips tags and collapses rolling repeats", () => {
    const cues = parseVtt(sample);
    expect(cues).toEqual([
      { startMs: 1000, endMs: 2500, text: "Hello & welcome" },
      { startMs: 2500, endMs: 4000, text: "to the show" },
      { startMs: 3_610_000, endMs: 3_611_000, text: "After a pause" },
    ]);
  });

  it("turns cues into paragraphs split by long pauses", () => {
    expect(vttToText(sample)).toBe("Hello & welcome to the show\n\nAfter a pause");
  });

  it("round-trips through toVtt", () => {
    const cues = parseVtt(sample);
    expect(parseVtt(toVtt(cues))).toEqual(cues);
    expect(toVtt(cues)).toContain("01:00:10.000 --> 01:00:11.000");
  });

  it("tells real speech from music and hallucinations", () => {
    expect(hasSpeech("[Music] you. Thank you. ♪ la la ♪")).toBe(false);
    expect(hasSpeech("Дякую за перегляд")).toBe(false);
    expect(hasSpeech("Today we build a small solar charger from scratch")).toBe(true);
  });
});
