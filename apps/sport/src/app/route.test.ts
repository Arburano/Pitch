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
      { tab: "plan", dayId: null, planId: "p1" },
      { tab: "plan", dayId: "d1", planId: "p1" },
      { tab: "plan-new" },
      { tab: "plan-template", step: 1 },
      { tab: "plan-template", step: 2 },
      { tab: "plan-import" },
      { tab: "plan-starter", id: "5x5" },
      { tab: "analytics", view: "overview", key: null },
      { tab: "analytics", view: "exercises", key: null },
      { tab: "analytics", view: "exercises", key: "fedb:Barbell_Bench_Press_-_Medium_Grip" },
      { tab: "analytics", view: "muscles", key: null },
      { tab: "analytics", view: "body", key: null },
      { tab: "analytics", view: "records", key: null },
      { tab: "exercises", key: null, muscle: null },
      { tab: "exercises", key: "custom:0193ab12-aaaa", muscle: null },
      { tab: "exercises", key: null, muscle: "chest" },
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
    expect(parseRoute("#/plan/starter/<x>")).toEqual({ tab: "plan-new" });
    expect(parseRoute("#/plan/p/<x>")).toEqual({ tab: "plan", dayId: null });
    expect(parseRoute("#/analytics/nope")).toEqual({
      tab: "analytics",
      view: "overview",
      key: null,
    });
    expect(parseRoute("#/exercises/%E0%A4%A")).toEqual({
      tab: "exercises",
      key: null,
      muscle: null,
    });
    expect(parseRoute("#/exercises/muscle/<b>")).toEqual({
      tab: "exercises",
      key: null,
      muscle: null,
    });
    expect(href({ tab: "analytics" })).toBe("#/analytics");
    expect(href({ tab: "exercises" })).toBe("#/exercises");
  });

  it("keeps the session and past workouts under the Тренування tab", () => {
    expect(tabOf({ tab: "session" })).toBe("train");
    expect(tabOf({ tab: "workout", id: "x" })).toBe("train");
    expect(tabOf({ tab: "plan", dayId: "x" })).toBe("plan");
    expect(tabOf({ tab: "plan-import" })).toBe("plan");
    expect(tabOf({ tab: "plan-starter", id: "5x5" })).toBe("plan");
  });
});
