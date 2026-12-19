import { describe, expect, it } from "vitest";
import { href, parseRoute, type Route, tabOf } from "./route";

describe("route", () => {
  it("round-trips every route through the hash", () => {
    const routes: Route[] = [
      { tab: "train" },
      { tab: "workout", id: "0193ab12-aaaa" },
      { tab: "session" },
      { tab: "finish" },
      { tab: "plan", dayId: null },
      { tab: "plan", dayId: "d1" },
      { tab: "analytics" },
      { tab: "exercises" },
      { tab: "settings" },
    ];
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r);
  });

  it("falls back to Тренування on unknown or malformed hashes", () => {
    expect(parseRoute("")).toEqual({ tab: "train" });
    expect(parseRoute("#/nope")).toEqual({ tab: "train" });
    expect(parseRoute("#/workout/")).toEqual({ tab: "train" });
    expect(parseRoute("#/workout/<script>")).toEqual({ tab: "train" });
    expect(parseRoute("#/plan/day/")).toEqual({ tab: "plan", dayId: null });
  });

  it("keeps the session and past workouts under the Тренування tab", () => {
    expect(tabOf({ tab: "session" })).toBe("train");
    expect(tabOf({ tab: "workout", id: "x" })).toBe("train");
    expect(tabOf({ tab: "plan", dayId: "x" })).toBe("plan");
  });
});
