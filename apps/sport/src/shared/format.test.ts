import { describe, expect, it } from "vitest";
import { clock, elapsed, num, repsRange, shortDate, tonnage, weight } from "./format";

describe("format", () => {
  it("shows weights in the unit with a locale decimal separator", () => {
    expect(weight(82_500, "kg", "uk")).toBe("82,5");
    expect(weight(82_500, "kg", "en")).toBe("82.5");
    expect(weight(102_058, "lb", "en")).toBe("225");
    expect(weight(null, "kg", "uk")).toBe("–");
  });

  it("shows volume in tonnes with one decimal", () => {
    expect(tonnage(7_900_000, "kg", "uk")).toBe("7,9");
    expect(tonnage(123_456_000, "kg", "en")).toBe("123");
  });

  it("formats timers and durations", () => {
    expect(clock(150)).toBe("2:30");
    expect(clock(-3)).toBe("0:00");
    expect(elapsed(24 * 60_000 + 13_000)).toBe("24:13");
    expect(elapsed(3_600_000 + 61_000)).toBe("1:01:01");
  });

  it("formats rep ranges and short dates", () => {
    expect(repsRange(6, 8)).toBe("6–8");
    expect(repsRange(8, 8)).toBe("8");
    expect(repsRange(null, null)).toBe("–");
    expect(shortDate("2026-12-13", "en")).toMatch(/13/);
    expect(num(2.5, "uk")).toBe("2,5");
  });
});
