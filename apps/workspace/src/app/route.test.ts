import { describe, expect, it } from "vitest";
import { href, parseRoute, type Route } from "./route";

describe("route", () => {
  it("round-trips every tab and a project id", () => {
    const routes: Route[] = [
      { tab: "today" },
      { tab: "projects" },
      { tab: "projects", projectId: "0193-ab/c" },
      { tab: "notes" },
      { tab: "agent" },
      { tab: "review" },
    ];
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r);
  });

  it("falls back to today for unknown hashes", () => {
    expect(parseRoute("")).toEqual({ tab: "today" });
    expect(parseRoute("#/nope")).toEqual({ tab: "today" });
  });
});
