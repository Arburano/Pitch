import { describe, expect, it } from "vitest";
import { href, parseRoute, type Route } from "./route";

describe("route", () => {
  it("round-trips every tab and a project id", () => {
    const routes: Route[] = [
      { tab: "today" },
      { tab: "today", view: "plan" },
      { tab: "today", view: "template" },
      { tab: "projects" },
      { tab: "projects", projectId: "0193-ab/c" },
      { tab: "notes" },
      { tab: "notes", notes: { view: "folder", folder: "Minecraft Rust/Світ" } },
      { tab: "notes", notes: { view: "note", path: "A/Формат чанків.md" } },
      { tab: "notes", notes: { view: "note", path: "A/b?c#d.md", edit: true } },
      { tab: "notes", notes: { view: "search" } },
      { tab: "notes", notes: { view: "search", q: "чанк & co", tag: "minecraft-rust" } },
      { tab: "notes", notes: { view: "trash" } },
      { tab: "agent" },
      { tab: "agent", threadId: "0193-th/1" },
      { tab: "agent", view: "proposals" },
      { tab: "review" },
      { tab: "review", view: "day" },
      { tab: "review", view: "day", date: "2026-10-25" },
    ];
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r);
  });

  it("falls back to today for unknown hashes", () => {
    expect(parseRoute("")).toEqual({ tab: "today" });
    expect(parseRoute("#/nope")).toEqual({ tab: "today" });
    expect(parseRoute("#/notes/note/%E0%A4%A")).toEqual({ tab: "notes" });
    expect(parseRoute("#/review/day/2026-02-31")).toEqual({ tab: "review", view: "day" });
    expect(parseRoute("#/notes/whatever")).toEqual({ tab: "notes" });
  });
});
