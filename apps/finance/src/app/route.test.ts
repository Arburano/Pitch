import { describe, expect, it } from "vitest";
import { href, parseRoute, type Route } from "./route";

describe("route", () => {
  it("round-trips hashes", () => {
    expect(parseRoute("")).toEqual({ tab: "overview" });
    expect(parseRoute("#/operations")).toEqual({ tab: "operations", kind: "expense" });
    expect(parseRoute("#/operations/income")).toEqual({ tab: "operations", kind: "income" });
    expect(href({ tab: "operations", kind: "income" })).toBe("#/operations/income");
    expect(href({ tab: "overview" })).toBe("#/");
  });

  it("parses analytics and budget sub-screens", () => {
    expect(parseRoute("#/analytics")).toEqual({ tab: "analytics", view: "structure" });
    expect(parseRoute("#/analytics/bogus")).toEqual({ tab: "analytics", view: "structure" });
    expect(parseRoute("#/budget/history")).toEqual({ tab: "budget", view: "history" });
    expect(parseRoute("#/budget")).toEqual({ tab: "budget", view: "month" });
    expect(parseRoute("#/subs")).toEqual({ tab: "subs" });
    expect(parseRoute("#/savings")).toEqual({ tab: "savings" });
    const all: Route[] = [
      { tab: "analytics", view: "structure" },
      { tab: "analytics", view: "dynamics" },
      { tab: "analytics", view: "summary" },
      { tab: "budget", view: "month" },
      { tab: "budget", view: "history" },
      { tab: "subs" },
      { tab: "savings" },
    ];
    for (const r of all) expect(parseRoute(href(r))).toEqual(r);
  });

  it("parses settings sections", () => {
    expect(parseRoute("#/settings")).toEqual({ tab: "settings", section: null });
    expect(parseRoute("#/settings/sync")).toEqual({ tab: "settings", section: "sync" });
    expect(parseRoute("#/settings/bogus")).toEqual({ tab: "settings", section: null });
    for (const section of [null, "currency", "export"] as const) {
      const r: Route = { tab: "settings", section };
      expect(parseRoute(href(r))).toEqual(r);
    }
  });

  it("keeps operation filters in the hash", () => {
    const all: Route[] = [
      { tab: "operations", kind: "transfer" },
      { tab: "operations", kind: "expense", filter: { month: "2026-11", category: "c1:own" } },
      {
        tab: "operations",
        kind: "income",
        filter: {
          from: "2026-11-05",
          to: "2026-12-04",
          account: "a1",
          tag: "Відпустка & Ко",
          q: "кава?",
        },
      },
      { tab: "operations", kind: "expense", filter: { all: true, q: "100% #1/2" } },
      { tab: "analytics", view: "dynamics", filter: { month: "2026-10", account: "a1" } },
    ];
    for (const r of all) expect(parseRoute(href(r))).toEqual(r);
  });

  it("drops a broken period instead of failing", () => {
    expect(parseRoute("#/operations?month=2026-13&from=2026-12-05&to=2026-12-01")).toEqual({
      tab: "operations",
      kind: "expense",
    });
  });
});
