import { describe, expect, it } from "vitest";
import { clipFor, exerciseShot } from "./clip";

const ex = (name: string, equipment: string | null = null) =>
  ({ name, equipment, primary: ["quads"], secondary: ["glutes"] }) as const;

describe("рух фігури за назвою вправи", () => {
  it.each([
    ["Barbell Squat", "squat"],
    ["Barbell Bench Press - Medium Grip", "benchPress"],
    ["Romanian Deadlift", "hinge"],
    ["Pullups", "pullUp"],
    ["Side Bridge", "sidePlank"],
    ["Band Foot Eversion", "footEversion"],
    ["Chin Tuck", "chinTuck"],
  ])("%s → %s", (name, clip) => {
    expect(clipFor(ex(name))).toBe(clip);
  });

  it.each(["Barbell Hack Squat", "Incline Dumbbell Press", "Leg Press", "Hang Clean", "Moon Hop"])(
    "без чужого руху: %s",
    (name) => {
      expect(clipFor(ex(name))).toBeNull();
    },
  );

  it("бере знаряддя з обладнання й підсвічує лише робочі м'язи", () => {
    const s = exerciseShot(ex("Dumbbell Squat", "dumbbell"));
    expect(s).toMatchObject({
      clip: "squat",
      props: ["dumbbells"],
      levels: { quads: 4, glutes: 2 },
    });
    expect(exerciseShot(ex("Moon Hop"))).toMatchObject({ levels: { quads: 4 } });
    expect(exerciseShot(ex("Moon Hop")).clip).toBeUndefined();
  });
});
