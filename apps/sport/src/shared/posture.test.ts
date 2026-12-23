import { describe, expect, it } from "vitest";
import {
  apexOf,
  type Curve,
  curvesProblem,
  EXAMPLE,
  parsePosture,
  regionOf,
  slouchOf,
  withSlouch,
} from "./posture";

const curve = (from: string, to: string): Curve => ({ from, to, deg: 20, side: "r" });

describe("постава", () => {
  it("називає дугу за вершиною", () => {
    expect((EXAMPLE.curves ?? []).map((c) => [apexOf(c), regionOf(c)])).toEqual([
      ["T8", "thoracic"],
      ["L2", "lumbar"],
    ]);
    expect(regionOf(curve("T10", "L2"))).toBe("junction");
  });

  it("не приймає перевернутих дуг і накладання, спільний хребець дозволено", () => {
    expect(curvesProblem([curve("T11", "T5")])).toBe("order");
    expect(curvesProblem([curve("T5", "T11"), curve("T9", "L3")])).toBe("overlap");
    expect(curvesProblem([curve("T11", "L4"), curve("T5", "T11")])).toBeNull();
    expect(curvesProblem([])).toBeNull();
  });

  it("читає збережене й відкидає зіпсоване", () => {
    expect(parsePosture(JSON.stringify(EXAMPLE))).toEqual(EXAMPLE);
    expect(parsePosture("{")).toBeNull();
    expect(parsePosture('{"curves":[{"from":"T1","to":"X9","deg":20,"side":"l"}]}')).toBeNull();
    expect(
      parsePosture('{"curves":[{"from":"T1","to":"T5","deg":900,"side":"l"}]}')?.curves,
    ).toEqual([]);
  });

  it("сутулість зберігається туди й назад", () => {
    for (const s of ["none", "some", "strong"] as const)
      expect(slouchOf(withSlouch([], s))).toBe(s);
  });
});
