import type { QuickToken } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { quickSegments, withQuickDate } from "./quickText";

const text = "завтра о 20 чанки #mc !1";
const tokens: QuickToken[] = [
  { kind: "date", text: "завтра", start: 0, end: 6, value: "2026-12-14" },
  { kind: "time", text: "о 20", start: 7, end: 11, value: "20:00" },
  { kind: "project", text: "#mc", start: 18, end: 21, value: "p1" },
  { kind: "priority", text: "!1", start: 22, end: 24, value: "1" },
];

describe("quick text", () => {
  it("splits the phrase into plain and recognized segments", () => {
    const s = quickSegments(text, tokens);
    expect(s.map((x) => x.text).join("")).toBe(text);
    expect(s.filter((x) => x.token).map((x) => x.text)).toEqual(["завтра", "о 20", "#mc", "!1"]);
  });

  it("replaces the date with a quick date and clears date, time for «no date»", () => {
    expect(withQuickDate(text, tokens, "сьогодні")).toBe("сьогодні о 20 чанки #mc !1");
    expect(withQuickDate(text, tokens, null)).toBe("чанки #mc !1");
  });
});
