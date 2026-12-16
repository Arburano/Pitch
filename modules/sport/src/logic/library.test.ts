import { describe, expect, it } from "vitest";
import exercisesJson from "../../data/exercises.json";
import instructionsJson from "../../data/instructions.json";
import ukJson from "../../data/uk.json";
import {
  EQUIPMENT,
  type LibraryExercise,
  MUSCLE_GROUPS,
  type MuscleGroup,
  matchScore,
  normalizeText,
  type SearchableExercise,
  searchExercises,
  type UkNames,
  withUk,
} from "./library";

const exercises = exercisesJson as LibraryExercise[];
const instructions = instructionsJson as Record<string, string[]>;
const uk = ukJson as UkNames;
const library = withUk(exercises, uk);

function item(
  key: string,
  name: string,
  extra: Partial<SearchableExercise> = {},
): SearchableExercise {
  return { key, name, primary: ["chest"], equipment: "barbell", ...extra };
}

describe("normalizeText", () => {
  it("ignores case, diacritics, apostrophes and punctuation", () => {
    expect(normalizeText("  Crème-BRÛLÉE  ")).toBe("creme brulee");
    expect(normalizeText("Зап'ясть")).toBe(normalizeText("запʼясть"));
    expect(normalizeText("Їжак й ґанок")).toBe(normalizeText("іжак и ґанок"));
    expect(normalizeText("Push-Ups_-_Close")).toBe("push ups close");
  });
});

describe("matchScore", () => {
  it("ranks exact > prefix > word > substring > scattered words", () => {
    expect(matchScore("Bench Press", "bench press")).toBe(4);
    expect(matchScore("Bench Press Wide", "bench")).toBe(3);
    expect(matchScore("Barbell Bench Press", "bench")).toBe(2);
    expect(matchScore("Dumbbell Press", "bell")).toBe(1);
    expect(matchScore("Bench Press", "press bench")).toBe(0.5);
    expect(matchScore("Bench Press", "squat")).toBe(0);
  });

  it("matches joined words (pullup ~ Pull-Up)", () => {
    expect(matchScore("Pull-Ups", "pullup")).toBe(1);
  });
});

describe("searchExercises", () => {
  const items = [
    item("a", "Incline Dumbbell Press"),
    item("b", "Press Under"),
    item("c", "Compressor Thing"),
    item("d", "Barbell Press", { nameUk: "Жим штанги", aliases: ["ohp"] }),
    item("e", "Leg Press", { primary: ["quads"], secondary: ["glutes"], equipment: "machine" }),
  ];

  it("orders prefix > word start > substring, shorter first", () => {
    expect(searchExercises(items, "press").map((i) => i.key)).toEqual(["b", "e", "d", "a", "c"]);
  });

  it("finds by Ukrainian name and alias, case-insensitively", () => {
    expect(searchExercises(items, "ЖИМ").map((i) => i.key)).toEqual(["d"]);
    expect(searchExercises(items, "OHP").map((i) => i.key)).toEqual(["d"]);
  });

  it("filters by muscle (primary by default) and equipment", () => {
    expect(searchExercises(items, "", { muscle: "quads" }).map((i) => i.key)).toEqual(["e"]);
    expect(searchExercises(items, "", { muscle: "glutes" })).toEqual([]);
    expect(
      searchExercises(items, "", { muscle: ["glutes"], includeSecondary: true }).map((i) => i.key),
    ).toEqual(["e"]);
    expect(searchExercises(items, "press", { equipment: ["machine"] }).map((i) => i.key)).toEqual([
      "e",
    ]);
  });

  it("keeps input order for an empty query and applies limit", () => {
    expect(searchExercises(items, "  ").map((i) => i.key)).toEqual(["a", "b", "c", "d", "e"]);
    expect(searchExercises(items, "press", { limit: 2 }).map((i) => i.key)).toEqual(["b", "e"]);
  });
});

describe("library data", () => {
  it("has the pinned free-exercise-db set with unique keys", () => {
    expect(exercises.length).toBeGreaterThanOrEqual(800);
    expect(new Set(exercises.map((e) => e.key)).size).toBe(exercises.length);
    for (const e of exercises) expect(e.key).toMatch(/^fedb:[A-Za-z0-9_-]+$/);
  });

  it("uses only UI muscle groups, never images", () => {
    const groups = new Set<string>(MUSCLE_GROUPS);
    const equipment = new Set<string>(EQUIPMENT);
    for (const e of exercises) {
      expect(e.primary.length).toBeGreaterThan(0);
      for (const g of [...e.primary, ...e.secondary]) expect(groups.has(g)).toBe(true);
      for (const g of e.secondary) expect(e.primary).not.toContain(g);
      if (e.equipment !== null) expect(equipment.has(e.equipment)).toBe(true);
      expect(Object.keys(e)).not.toContain("images");
      expect(Object.keys(e)).not.toContain("instructions");
    }
  });

  it("maps source muscles to merged groups", () => {
    const byKey = new Map(exercises.map((e) => [e.key, e]));
    const muscles = (key: string): MuscleGroup[] => byKey.get(key)?.primary ?? [];
    expect(muscles("fedb:Barbell_Squat")).toEqual(["quads"]);
    expect(muscles("fedb:Leverage_High_Row")).toEqual(["lats"]); // middle back → lats
    expect(muscles("fedb:Thigh_Abductor")).toEqual(["glutes"]); // abductors → glutes
    expect(byKey.get("fedb:Plank")?.mode).toBe("time");
    expect(byKey.get("fedb:Farmers_Walk")?.mode).toBe("distance");
  });

  it("has instructions for every exercise and Ukrainian names for known keys only", () => {
    expect(Object.keys(instructions).sort()).toEqual(exercises.map((e) => e.key).sort());
    const keys = new Set(exercises.map((e) => e.key));
    expect(Object.keys(uk).length).toBeGreaterThanOrEqual(140);
    for (const [key, value] of Object.entries(uk)) {
      expect(keys.has(key)).toBe(true);
      expect(value.name_uk.trim()).not.toBe("");
      expect(value.cue_uk.trim()).not.toBe("");
    }
  });

  it("finds common exercises in both languages", () => {
    const first = (q: string, options = {}) => searchExercises(library, q, options)[0]?.key;
    expect(first("жим лежачи")).toBe("fedb:Barbell_Bench_Press_-_Medium_Grip");
    expect(first("присідання зі штангою")).toBe("fedb:Barbell_Squat");
    expect(first("rdl")).toBe("fedb:Romanian_Deadlift");
    expect(first("pullups")).toBe("fedb:Pullups");
    expect(first("planka")).toBeUndefined();
    expect(first("ПЛАНКА")).toBe("fedb:Plank");
    const curls = searchExercises(library, "curl", { muscle: "biceps", equipment: "barbell" });
    expect(curls.map((e) => e.key)).toContain("fedb:Barbell_Curl");
    for (const e of curls) {
      expect(e.equipment).toBe("barbell");
      expect(e.primary).toContain("biceps");
    }
  });
});
