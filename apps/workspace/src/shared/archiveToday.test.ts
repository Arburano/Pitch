import { expect, it } from "vitest";
import { archiveCount, archiveToday, lastTitle } from "./archiveToday";

const last = (json: object, text = "") => ({ json: JSON.stringify(json), text });

it("counts today by the local date and the whole week", () => {
  const times = [
    "2026-12-22T08:00:00Z",
    "2026-12-21T22:30:00Z", // 00:30 on the 22nd in Kyiv
    "2026-12-21T21:30:00Z",
  ].map((s) => Date.parse(s));
  expect(archiveToday({ available: true, times }, "2026-12-22", "Europe/Kyiv")).toEqual({
    today: 2,
    week: 3,
    title: undefined,
  });
});

it("counts a past period without what was saved later", () => {
  const times = ["2026-12-22T08:00:00Z", "2026-12-20T21:59:00Z", "2026-12-13T22:00:00Z"].map((s) =>
    Date.parse(s),
  );
  const r = { available: true, times };
  expect(archiveCount(r, "2026-12-14", "2026-12-20", "Europe/Kyiv")).toBe(2);
  expect(
    archiveCount({ available: false, times: [] }, "2026-12-14", "2026-12-20", "UTC"),
  ).toBeNull();
});

it("is empty without Archive or without items", () => {
  expect(archiveToday({ available: false, times: [] }, "2026-12-22", "UTC")).toBeNull();
  expect(archiveToday({ available: true, times: [], last: null }, "2026-12-22", "UTC")).toBeNull();
});

it("names the latest item like the Archive feed", () => {
  const url = "https://example.com/posts/cold-water";
  expect(lastTitle(last({ ai: { title: "AI" }, source: { title: "Page", url } }, url))).toBe("AI");
  expect(lastTitle(last({ source: { title: "Page", url } }, url))).toBe("Page");
  expect(lastTitle(last({ source: { url } }, url))).toBe("example.com — cold water");
  expect(lastTitle(last({}, "\n  Ідея дня\nдеталі"))).toBe("Ідея дня");
  expect(lastTitle(last({}, "я".repeat(300)))).toBe(`${"я".repeat(120)}…`);
  expect(lastTitle(last({}))).toBeUndefined();
  expect(lastTitle({ json: "{", text: "x" })).toBeUndefined();
});
