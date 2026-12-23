import type { MappingEntry, PlanItemView } from "@study/sport-module";
import { describe, expect, it } from "vitest";
import {
  checkForm,
  errorColumn,
  errorLine,
  errorSnippet,
  formToPatch,
  initialChoices,
  itemToForm,
  markdownLines,
  mergeChoices,
  parseContext,
  templateInput,
  toMapping,
  unresolved,
} from "./logic";

const item: PlanItemView = {
  id: "i1",
  dayId: "d1",
  ord: 0,
  exerciseKey: "fedb:Barbell_Squat",
  exerciseName: "Barbell Squat",
  exerciseNameUk: null,
  groupLabel: null,
  sets: 4,
  repsMin: 6,
  repsMax: 8,
  durationMinS: null,
  durationMaxS: null,
  rirMin: 2,
  rirMax: 2,
  restS: 150,
  warmupSets: 2,
  technique: null,
  load: { kind: "weight", loadG: 82_500 },
  progression: { type: "double", incrementG: 2500 },
  notes: null,
};

const entry = (
  name: string,
  status: MappingEntry["status"],
  key: string | null,
  confidence = 1,
): MappingEntry => ({
  name,
  nameUk: null,
  status,
  best: key ? { key, name, nameUk: null, confidence } : null,
  candidates: key ? [{ key, name, nameUk: null, confidence }] : [],
  occurrences: 1,
});

describe("item form", () => {
  it("round-trips a plan item through the form in kg", () => {
    const f = itemToForm(item, "kg");
    expect(f.loadValue).toBe(82.5);
    expect(f.increment).toBe(2.5);
    expect(f.technique).toBe("normal");
    const patch = formToPatch(f, "kg");
    expect(patch.load).toEqual({ kind: "weight", loadG: 82_500 });
    expect(patch.progression).toEqual({ type: "double", incrementG: 2500 });
    expect(patch.technique).toBeNull();
    expect(patch.notes).toBeNull();
  });

  it("uses the plan rule when the item has none and drops the step for RIR", () => {
    const f = { ...itemToForm(item, "kg"), rule: "plan" as const };
    expect(formToPatch(f, "kg").progression).toBeNull();
    expect(formToPatch({ ...f, rule: "rir" }, "kg").progression).toEqual({ type: "rir" });
  });

  it("flags inverted ranges and bad loads", () => {
    const f = itemToForm(item, "kg");
    expect(checkForm(f)).toBeNull();
    expect(checkForm({ ...f, repsMin: 10, repsMax: 8 })).toBe("reps");
    expect(checkForm({ ...f, rirMin: 3, rirMax: 1 })).toBe("rir");
    expect(checkForm({ ...f, loadKind: "percent1rm", loadValue: 120 })).toBe("load");
    expect(checkForm({ ...f, increment: 0 })).toBe("increment");
  });
});

describe("mapping", () => {
  const entries = [
    entry("Barbell Squat", "exact", "fedb:Barbell_Squat"),
    entry("BB Bench", "auto", "fedb:Bench", 0.93),
    entry("Cable Fly", "choose", "fedb:Cable_Crossover", 0.81),
    entry("Smith Machine Shrug", "create", null),
  ];

  it("pre-selects confident matches and leaves the rest to choose", () => {
    const c = initialChoices(entries);
    expect(unresolved(entries, c).map((m) => m.name)).toEqual(["Cable Fly", "Smith Machine Shrug"]);
    expect(toMapping(entries, c)).toEqual({
      "Barbell Squat": "fedb:Barbell_Squat",
      "BB Bench": "fedb:Bench",
    });
  });

  it("builds create specs and keeps choices after a re-check", () => {
    const c = initialChoices(entries);
    c["cable fly"] = {
      kind: "key",
      key: "fedb:Cable_Crossover",
      name: "Cable Crossover",
      nameUk: null,
      confidence: 0.81,
    };
    c["smith machine shrug"] = { kind: "create", primary: ["traps"], equipment: "machine" };
    expect(unresolved(entries, c)).toEqual([]);
    expect(toMapping(entries, c)["Smith Machine Shrug"]).toEqual({
      create: { primary: ["traps"], equipment: "machine" },
    });
    const again = mergeChoices(entries, c);
    expect(again["cable fly"]).toEqual(c["cable fly"]);
  });
});

describe("error snippet", () => {
  const reply = 'Ось план.\n\n```json\n{\n  "a": 1,\n  "b": 2,,\n  "c": 3\n}\n```\n';

  it("reads the line from uk and en messages", () => {
    expect(errorLine("зайва кома (рядок 3, стовпець 9)")).toBe(3);
    expect(errorLine("extra comma (line 12, column 2)")).toBe(12);
    expect(errorLine("немає обовʼязкового поля")).toBeNull();
  });

  it("shows numbered lines of the JSON block around the error", () => {
    const s = errorSnippet(reply, 3, 1);
    expect(s?.map((l) => l.n)).toEqual([2, 3, 4]);
    expect(s?.find((l) => l.error)?.text).toBe('  "b": 2,,');
    expect(errorSnippet("no json here", 1)).toBeNull();
  });

  it("crops long lines around the error column", () => {
    const long = `\`\`\`json\n{\n  "x": "${"a".repeat(200)}",,\n}\n\`\`\``;
    expect(errorColumn("зайва кома (рядок 3, стовпець 211)")).toBe(211);
    const line = errorSnippet(long, 2, 0, 211)?.[0]?.text ?? "";
    expect(line.startsWith("…")).toBe(true);
    expect(line).toContain(",,");
    expect(line.length).toBeLessThanOrEqual(62);
  });
});

describe("template context", () => {
  it("falls back to defaults on broken or hostile storage", () => {
    expect(parseContext("{oops").goal).toBe("hypertrophy");
    const c = parseContext(
      JSON.stringify({
        goal: "x",
        daysPerWeek: 99,
        equipment: ["barbell", "laser"],
        weekdays: [1, 9, 1],
      }),
    );
    expect(c.daysPerWeek).toBe(7);
    expect(c.equipment).toEqual(["barbell"]);
    expect(c.weekdays).toEqual([1]);
  });

  it("sends weekdays only when they match the number of days", () => {
    const c = parseContext(JSON.stringify({ daysPerWeek: 2, weekdays: [1, 4] }));
    expect(templateInput(c, "uk").weekdays).toEqual([1, 4]);
    expect(templateInput({ ...c, daysPerWeek: 3 }, "uk")).not.toHaveProperty("weekdays");
  });

  it("highlights only context values", () => {
    const lines = markdownLines("# T\n\n## Мій контекст\n\n- Ціль: сила\n\n## Вимоги\n\n- a: b");
    expect(lines.filter((l) => l.value).map((l) => l.value)).toEqual(["сила"]);
  });
});
