import { describe, expect, it } from "vitest";
import { href, parseRoute } from "./route";

describe("route", () => {
  it("round-trips tabs and topic lists", () => {
    for (const r of [
      { tab: "inbox" },
      { tab: "news" },
      { tab: "news", view: "sources" },
      { tab: "search" },
      { tab: "settings" },
      { tab: "settings", view: "backup-topics" },
      { tab: "trash" },
      { tab: "topics" },
      { tab: "topics", list: "bookmarks" },
      { tab: "topics", list: "topic:show/2" },
      { tab: "item", id: "0190-a/b" },
    ] as const) {
      expect(parseRoute(href(r))).toEqual(r);
    }
    expect(parseRoute("#/item/")).toEqual({ tab: "inbox" });
    expect(parseRoute("#/nope")).toEqual({ tab: "inbox" });
    expect(parseRoute("#/settings/unknown")).toEqual({ tab: "settings" });
  });
});
