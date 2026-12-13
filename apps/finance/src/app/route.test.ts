import { describe, expect, it } from "vitest";
import { href, parseRoute } from "./route";

describe("route", () => {
  it("round-trips hashes", () => {
    expect(parseRoute("")).toEqual({ tab: "overview" });
    expect(parseRoute("#/operations")).toEqual({ tab: "operations", kind: "expense" });
    expect(parseRoute("#/operations/income")).toEqual({ tab: "operations", kind: "income" });
    expect(href({ tab: "operations", kind: "income" })).toBe("#/operations/income");
    expect(href({ tab: "overview" })).toBe("#/");
  });
});
