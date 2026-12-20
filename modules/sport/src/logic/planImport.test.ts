import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import exercisesJson from "../../data/exercises.json";
import ukJson from "../../data/uk.json";
import { type LibraryExercise, type UkNames, withUk } from "./library";
import { buildMatcher, matchExerciseName, nameTokens } from "./nameMatch";
import { checkPlanText, messageForAi } from "./planCheck";
import { planPreview, planToDraft } from "./planConvert";
import { applyPlanFixes, rpeToRir, slugKey } from "./planFixes";
import { sportPlanSchema } from "./planFormat";
import { findJsonBlock, JsonSyntaxError, parseJsonStrict } from "./planJson";
import { bestsLabel, laggingLabel, renderTemplate, weekdaysLabel } from "./planTemplate";
import { PLAN_TEMPLATE_EN, PLAN_TEMPLATE_UK } from "./planTemplateText";

const DOCS = join(import.meta.dirname, "../../../../docs/sport");
const jsonSchema = JSON.parse(readFileSync(join(DOCS, "sport-plan.schema.json"), "utf8"));
const docTemplate = readFileSync(join(DOCS, "plan-template.md"), "utf8");
const EXAMPLE = jsonSchema.examples[0];
const library = withUk(exercisesJson as LibraryExercise[], ukJson as UkNames);

// ── Мінімальний валідатор JSON Schema (лише ключові слова, які є в sport-plan.schema.json) ──

type Schema = Record<string, unknown>;
const KNOWN = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "examples",
  "$defs",
  "$ref",
  "type",
  "const",
  "enum",
  "required",
  "additionalProperties",
  "properties",
  "items",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "minLength",
  "maxLength",
  "pattern",
  "oneOf",
  "not",
]);

function jsonSchemaErrors(s: Schema, v: unknown, path = "$", root: Schema = s): string[] {
  for (const k of Object.keys(s)) if (!KNOWN.has(k)) throw new Error(`Unsupported keyword ${k}`);
  if (typeof s.$ref === "string") {
    const def = (root.$defs as Record<string, Schema>)[s.$ref.replace("#/$defs/", "")];
    if (!def) throw new Error(`Bad $ref ${s.$ref}`);
    return jsonSchemaErrors(def, v, path, root);
  }
  const errs: string[] = [];
  const isObj = typeof v === "object" && v !== null && !Array.isArray(v);
  const typeOk: Record<string, boolean> = {
    object: isObj,
    array: Array.isArray(v),
    string: typeof v === "string",
    number: typeof v === "number",
    integer: Number.isInteger(v),
    boolean: typeof v === "boolean",
  };
  if (typeof s.type === "string" && !typeOk[s.type]) return [`${path}: type ${s.type}`];
  if ("const" in s && v !== s.const) errs.push(`${path}: const`);
  if (Array.isArray(s.enum) && !s.enum.includes(v)) errs.push(`${path}: enum`);
  if (typeof v === "number") {
    if (typeof s.minimum === "number" && v < s.minimum) errs.push(`${path}: minimum`);
    if (typeof s.maximum === "number" && v > s.maximum) errs.push(`${path}: maximum`);
    if (typeof s.exclusiveMinimum === "number" && v <= s.exclusiveMinimum)
      errs.push(`${path}: exclusiveMinimum`);
  }
  if (typeof v === "string") {
    const len = [...v].length;
    if (typeof s.minLength === "number" && len < s.minLength) errs.push(`${path}: minLength`);
    if (typeof s.maxLength === "number" && len > s.maxLength) errs.push(`${path}: maxLength`);
    if (typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(v))
      errs.push(`${path}: pattern`);
  }
  if (Array.isArray(v)) {
    if (typeof s.minItems === "number" && v.length < s.minItems) errs.push(`${path}: minItems`);
    if (typeof s.maxItems === "number" && v.length > s.maxItems) errs.push(`${path}: maxItems`);
    if (s.items) {
      for (const [i, x] of v.entries()) {
        errs.push(...jsonSchemaErrors(s.items as Schema, x, `${path}[${i}]`, root));
      }
    }
  }
  if (isObj) {
    const o = v as Record<string, unknown>;
    for (const r of (s.required as string[] | undefined) ?? [])
      if (!(r in o)) errs.push(`${path}: required ${r}`);
    const props = (s.properties as Record<string, Schema> | undefined) ?? {};
    for (const [k, x] of Object.entries(o)) {
      if (props[k]) errs.push(...jsonSchemaErrors(props[k], x, `${path}.${k}`, root));
      else if (s.additionalProperties === false) errs.push(`${path}: additional ${k}`);
    }
  }
  if (Array.isArray(s.oneOf)) {
    const ok = (s.oneOf as Schema[]).filter(
      (b) => jsonSchemaErrors(b, v, path, root).length === 0,
    ).length;
    if (ok !== 1) errs.push(`${path}: oneOf matched ${ok}`);
  }
  if (s.not && jsonSchemaErrors(s.not as Schema, v, path, root).length === 0)
    errs.push(`${path}: not`);
  return errs;
}

const clone = <T>(x: T): T => structuredClone(x);
const reply = (json: string, before = "Ось твій план:", after = "Успіхів у залі!") =>
  `${before}\n\n\`\`\`json\n${json}\n\`\`\`\n\n${after}`;

describe("sport-plan.schema.json ↔ zod", () => {
  it("accepts the schema's own example in both", () => {
    expect(jsonSchemaErrors(jsonSchema, EXAMPLE)).toEqual([]);
    expect(sportPlanSchema.safeParse(EXAMPLE).success).toBe(true);
  });

  it("checks the example in the template text too", () => {
    const m = /```json\n([\s\S]*?)\n```/.exec(PLAN_TEMPLATE_UK);
    const tpl = JSON.parse(m?.[1] ?? "");
    expect(jsonSchemaErrors(jsonSchema, tpl)).toEqual([]);
    expect(sportPlanSchema.safeParse(tpl).success).toBe(true);
  });

  const mutate = (fn: (p: typeof EXAMPLE) => void) => {
    const p = clone(EXAMPLE);
    fn(p);
    return p;
  };
  const cases: [string, unknown, boolean][] = [
    [
      "extra root field",
      mutate((p) => {
        p.extra = 1;
      }),
      false,
    ],
    [
      "wrong format",
      mutate((p) => {
        p.format = "plan";
      }),
      false,
    ],
    [
      "version 2",
      mutate((p) => {
        p.version = 2;
      }),
      false,
    ],
    [
      "reps as string",
      mutate((p) => {
        p.days[0].exercises[0].reps = "6-8";
      }),
      false,
    ],
    [
      "rir and rpe",
      mutate((p) => {
        p.days[0].exercises[0].rpe = 8;
      }),
      false,
    ],
    [
      "no reps nor duration",
      mutate((p) => {
        delete p.days[0].exercises[0].reps;
      }),
      false,
    ],
    [
      "reps and duration",
      mutate((p) => {
        p.days[0].exercises[0].durationSec = 30;
      }),
      false,
    ],
    [
      "bad day key",
      mutate((p) => {
        p.days[0].key = "Upper A";
      }),
      false,
    ],
    [
      "lower-case group",
      mutate((p) => {
        p.days[0].exercises[4].group = "a";
      }),
      false,
    ],
    [
      "progression type",
      mutate((p) => {
        p.progression = { type: "wave", increment: 1 };
      }),
      false,
    ],
    [
      "linear without increment",
      mutate((p) => {
        p.progression = { type: "linear" };
      }),
      false,
    ],
    [
      "zero increment",
      mutate((p) => {
        p.progression = { type: "double", increment: 0 };
      }),
      false,
    ],
    [
      "rir progression extra",
      mutate((p) => {
        p.progression = { type: "rir", increment: 1 };
      }),
      false,
    ],
    [
      "load weight",
      mutate((p) => {
        p.days[0].exercises[0].load = { type: "weight", value: 60 };
      }),
      true,
    ],
    [
      "load percent < 30",
      mutate((p) => {
        p.days[0].exercises[0].load = { type: "percent1rm", value: 20 };
      }),
      false,
    ],
    [
      "range with extra key",
      mutate((p) => {
        p.days[0].exercises[0].reps = { min: 6, max: 8, avg: 7 };
      }),
      false,
    ],
    [
      "16 exercises",
      mutate((p) => {
        p.days[0].exercises = Array(16).fill(p.days[0].exercises[0]);
      }),
      false,
    ],
    [
      "sets 11",
      mutate((p) => {
        p.days[0].exercises[0].sets = 11;
      }),
      false,
    ],
    [
      "setsFactor 0.2",
      mutate((p) => {
        p.weeks[5].setsFactor = 0.2;
      }),
      false,
    ],
    [
      "rpe instead of rir",
      mutate((p) => {
        delete p.days[0].exercises[0].rir;
        p.days[0].exercises[0].rpe = { min: 7, max: 8 };
      }),
      true,
    ],
    [
      "weekday 0",
      mutate((p) => {
        p.days[0].weekday = 0;
      }),
      false,
    ],
    [
      "no goal (optional)",
      mutate((p) => {
        delete p.goal;
      }),
      true,
    ],
  ];
  it.each(cases)("agrees on %s", (_name, plan, valid) => {
    expect(jsonSchemaErrors(jsonSchema, plan).length === 0).toBe(valid);
    expect(sportPlanSchema.safeParse(plan).success).toBe(valid);
  });
});

describe("findJsonBlock / parseJsonStrict", () => {
  it("prefers a ```json fence, then a plain fence, then bare braces", () => {
    expect(findJsonBlock('Text\n```\n{"a":1}\n```\nmore\n```json\n{"b":2}\n```')).toMatchObject({
      text: '{"b":2}',
      source: "fence-json",
    });
    expect(findJsonBlock('Here:\n```\n{"a":1}\n```')).toMatchObject({
      text: '{"a":1}',
      source: "fence",
    });
    expect(findJsonBlock('Sure! {"a": {"b": "}"}} hope it helps')).toMatchObject({
      text: '{"a": {"b": "}"}}',
      source: "braces",
    });
    expect(findJsonBlock("No JSON at all")).toBeNull();
  });

  it("takes a cut-off ```json block to the end", () => {
    const b = findJsonBlock('Plan:\n```json\n{"name": "X", "days": [');
    expect(b?.source).toBe("fence-json");
    expect(() => parseJsonStrict(b?.text ?? "")).toThrow(JsonSyntaxError);
  });

  it("reports a trailing comma with the JSON path and line", () => {
    const text = '{\n  "days": [\n    { "exercises": [\n      { "sets": 3 },\n    ] }\n  ]\n}';
    try {
      parseJsonStrict(text);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(JsonSyntaxError);
      const err = e as JsonSyntaxError;
      expect(err.code).toBe("trailing_comma");
      expect(err.path).toBe("days[0].exercises[1]");
      expect(err.line).toBe(5);
    }
    try {
      parseJsonStrict('{ "a": 1, "b": { "c": 2, } }');
    } catch (e) {
      expect((e as JsonSyntaxError).code).toBe("trailing_comma");
      expect((e as JsonSyntaxError).path).toBe("b");
    }
  });

  it("rejects comments and parses escapes", () => {
    expect(() => parseJsonStrict('{ "a": 1 // note\n}')).toThrow(/comment/);
    expect(parseJsonStrict('{"a":"\\u0416\\n","b":[1,-2.5e1,true,null]}')).toEqual({
      a: "Ж\n",
      b: [1, -25, true, null],
    });
    expect(parseJsonStrict('{"__proto__": 1}')).toEqual(JSON.parse('{"__proto__": 1}'));
  });
});

describe("applyPlanFixes", () => {
  it("turns strings into numbers and ranges, RPE into RIR, fills week numbers", () => {
    const input = {
      lengthWeeks: "2",
      daysPerWeek: "1",
      weeks: [{}, { deload: true }],
      days: [
        {
          name: "Upper A",
          exercises: [
            { exercise: "Bench", sets: "4", reps: "8-10", rpe: "8", restSec: "120", ord: 2 },
            {
              exercise: "Row",
              sets: 3,
              reps: "6–8",
              rpe: { min: 7, max: 8.5 },
              group: "b",
              ord: 1,
            },
            { exercise: "Plank", sets: 3, durationSec: "30 - 45", rir: 1.5 },
          ],
        },
      ],
    };
    const before = clone(input);
    const { value, fixes } = applyPlanFixes(input);
    expect(input).toEqual(before);
    const v = value as {
      lengthWeeks: number;
      weeks: { week: number }[];
      days: { key: string; exercises: Record<string, unknown>[] }[];
    };
    expect(v.lengthWeeks).toBe(2);
    expect(v.weeks.map((w) => w.week)).toEqual([1, 2]);
    expect(v.days[0]?.key).toBe("upper-a");
    // Порядок з ord (усі три мають ord? ні — у Plank немає, тож порядок списку).
    const [bench, row, plank] = v.days[0]?.exercises ?? [];
    expect(bench).toMatchObject({ sets: 4, reps: { min: 8, max: 10 }, rir: 2, restSec: 120 });
    expect(bench).not.toHaveProperty("rpe");
    expect(bench).not.toHaveProperty("ord");
    expect(row).toMatchObject({ reps: { min: 6, max: 8 }, rir: { min: 2, max: 3 }, group: "B" });
    expect(plank).toMatchObject({ durationSec: { min: 30, max: 45 }, rir: 2 });
    const codes = new Set(fixes.map((f) => f.code));
    for (const c of [
      "number_string",
      "range_string",
      "rpe_to_rir",
      "rir_round",
      "week_number",
      "day_key",
      "order_field",
      "group_case",
    ]) {
      expect(codes).toContain(c);
    }
    expect(fixes.find((f) => f.code === "range_string")?.path).toBe("days[0].exercises[0].reps");
  });

  it("sorts by ord only when every entry has it and generates missing weeks", () => {
    const { value } = applyPlanFixes({
      lengthWeeks: 3,
      days: [
        {
          key: "a",
          exercises: [
            { exercise: "B", ord: 2 },
            { exercise: "A", ord: 1 },
          ],
        },
      ],
    });
    const v = value as { weeks: unknown[]; days: { exercises: { exercise: string }[] }[] };
    expect(v.weeks).toEqual([{ week: 1 }, { week: 2 }, { week: 3 }]);
    expect(v.days[0]?.exercises.map((e) => e.exercise)).toEqual(["A", "B"]);
  });

  it("converts RPE ranges and slugs keys", () => {
    expect(rpeToRir(8)).toBe(2);
    expect(rpeToRir({ min: 7, max: 9 })).toEqual({ min: 1, max: 3 });
    expect(rpeToRir(10.5)).toBe(0);
    expect(slugKey("Push Day #1")).toBe("push-day-1");
    expect(slugKey("Верх")).toBe("");
  });
});

const MESSY_UK = `Звісно! Ось план на 3 дні з урахуванням твого плеча 💪

\`\`\`json
{
  "format": "lifeos.sport-plan",
  "version": "1",
  "name": "Full Body 3x",
  "nameUk": "Усе тіло 3×",
  "goal": "general",
  "units": "kg",
  "lengthWeeks": 4,
  "daysPerWeek": 3,
  "progression": { "type": "double", "increment": "2.5" },
  "weeks": [{ "week": 1 }, { "week": 2 }, { "week": 3 }, { "week": 4, "deload": true }],
  "days": [
    {
      "key": "day-a",
      "name": "Day A",
      "weekday": 1,
      "exercises": [
        { "exercise": "Присідання зі штангою", "sets": 3, "reps": "5-7", "rpe": 8, "restSec": 180 },
        { "exercise": "DB Bench Press", "sets": 3, "reps": "8-10", "rpe": "7-8", "restSec": 120 },
        { "exercise": "Cable Woodchopper Twist Deluxe", "exerciseUk": "Дроворуб на блоці", "sets": 2, "reps": 12, "rir": 2, "restSec": 60 }
      ]
    },
    {
      "key": "day-b",
      "name": "Day B",
      "weekday": 3,
      "exercises": [
        { "exercise": "Romanian Deadlift", "sets": 3, "reps": { "min": 8, "max": 10 }, "rir": 2, "restSec": 150 },
        { "exercise": "Pull Ups", "sets": 3, "reps": "6-10", "rir": 2, "restSec": 120, "load": { "type": "bodyweight" } }
      ]
    },
    {
      "key": "day-c",
      "name": "Day C",
      "weekday": 5,
      "exercises": [
        { "exercise": "Leg Press", "sets": 3, "reps": "10-12", "rir": 2 },
        { "exercise": "Plank", "sets": 3, "durationSec": "30-45", "restSec": 60, "load": { "type": "bodyweight" } }
      ]
    }
  ]
}
\`\`\`

Якщо плече болить — заміни жим на віджимання. Удачі!`;

describe("checkPlanText", () => {
  it("accepts the schema example wrapped in prose", () => {
    const r = checkPlanText(reply(JSON.stringify(EXAMPLE, null, 2)));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.fixes).toEqual([]);
    expect(r.plan?.days).toHaveLength(4);
    expect(r.messageForAi).toBeNull();
  });

  it("fixes a messy Ukrainian reply (RPE, string ranges, version string)", () => {
    const r = checkPlanText(MESSY_UK);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    const squat = r.plan?.days[0]?.exercises[0];
    expect(squat).toMatchObject({ reps: { min: 5, max: 7 }, rir: 2 });
    expect(r.plan?.days[0]?.exercises[1]?.rir).toEqual({ min: 2, max: 3 });
    expect(r.plan?.version).toBe(1);
    expect(r.warnings.map((w) => w.path)).toContain("days[2].exercises[0].restSec");
    expect(
      r.fixes.some((f) => f.code === "rpe_to_rir" && f.path === "days[0].exercises[0].rpe"),
    ).toBe(true);
  });

  it("returns a trailing comma as an error with path and the message for the AI", () => {
    const json = JSON.stringify(EXAMPLE, null, 2).replace(/("warmupSets": 2)(\s*\})/, "$1,$2");
    const r = checkPlanText(reply(json));
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ code: "trailing_comma", path: "days[0].exercises[0]" });
    expect(r.messageForAi).toContain("Застосунок не прийняв план.");
    expect(r.messageForAi).toContain("- days[0].exercises[0] — зайва кома");
  });

  it("lists schema and semantic errors with JSON paths like the doc", () => {
    const p = clone(EXAMPLE);
    p.days[0].exercises[0].reps = "6 до 8 повторів";
    p.days[0].exercises[1].reps = { min: 12, max: 10 };
    p.weeks.push({ week: 7 });
    p.days[1].exercises[0].tempo = "3-1-1";
    const r = checkPlanText(reply(JSON.stringify(p)));
    expect(r.ok).toBe(false);
    const byPath = Object.fromEntries(r.errors.map((e) => [e.path, e.message]));
    expect(byPath["days[0].exercises[0].reps"]).toBe(
      'рядок "6 до 8 повторів"; потрібне число або { "min": 6, "max": 8 }',
    );
    expect(byPath["days[1].exercises[0].tempo"]).toBe("зайве поле — прибери його");
    // Семантика рахується лише після схеми: виправимо схему й перевіримо ще раз.
    delete p.days[1].exercises[0].tempo;
    p.days[0].exercises[0].reps = 8;
    const r2 = checkPlanText(JSON.stringify(p));
    expect(r2.errors.map((e) => `${e.path} — ${e.message}`)).toEqual([
      "weeks — 7 записів, а lengthWeeks = 6",
      "days[0].exercises[1].reps — min 12 більший за max 10",
    ]);
    expect(r2.messageForAi).toBe(
      "Застосунок не прийняв план. Виправ лише ці місця й поверни повний JSON знову одним блоком ```json:\n\n" +
        "- weeks — 7 записів, а lengthWeeks = 6.\n" +
        "- days[0].exercises[1].reps — min 12 більший за max 10.\n",
    );
  });

  it("checks keys, weekdays, supersets, integers and both rir and rpe", () => {
    const p = clone(EXAMPLE);
    p.days[1].key = "upper-a";
    p.days[2].weekday = 1;
    p.days[0].exercises[0].group = "A";
    p.days[0].exercises[2].reps = 7.5;
    p.days[0].exercises[3].rpe = 8;
    const r = checkPlanText(JSON.stringify(p), "en");
    expect(r.errors.map((e) => e.path)).toEqual(["days[0].exercises[3].rpe"]);
    expect(r.errors[0]?.message).toBe("both rir and rpe — keep one (RIR = 10 − RPE)");
    delete p.days[0].exercises[3].rpe;
    const r2 = checkPlanText(JSON.stringify(p), "en");
    expect(r2.errors.map((e) => `${e.path}: ${e.code}`)).toEqual([
      "days[0].exercises[2].reps: not_integer",
      "days[0].exercises[4].group: group_not_adjacent",
      "days[1].key: duplicate_key",
      "days[2].weekday: duplicate_weekday",
    ]);
  });

  it("handles no JSON, cut-off replies, smart quotes and wrong types", () => {
    const none = checkPlanText("Sorry, I can't help with that.");
    expect(none).toMatchObject({ ok: false, found: false });
    expect(none.messageForAi).toContain("не знайшов JSON");

    const cut = checkPlanText(
      `Plan:\n\`\`\`json\n${JSON.stringify(EXAMPLE, null, 2).slice(0, 500)}`,
    );
    expect(cut.errors[0]?.code).toBe("unexpected_end");

    let q = 0;
    const smart = checkPlanText(JSON.stringify(EXAMPLE).replace(/"/g, () => (q++ % 2 ? "”" : "“")));
    expect(smart.ok).toBe(true);
    expect(smart.fixes[0]?.code).toBe("smart_quotes");

    const p = clone(EXAMPLE);
    p.units = "kgs";
    p.lengthWeeks = 6.5;
    delete p.name;
    p.progression = { type: "wave", increment: 2 };
    const bad = checkPlanText(JSON.stringify(p));
    const byPath = Object.fromEntries(bad.errors.map((e) => [e.path, e.message]));
    expect(byPath.units).toBe('рядок "kgs" — допустимо: kg, lb');
    expect(byPath.lengthWeeks).toBe("число 6.5; потрібне ціле число");
    expect(byPath.name).toBe("немає обовʼязкового поля");
    expect(byPath["progression.type"]).toBe('рядок "wave" — допустимо: linear, double, rir, none');
  });

  it("caps the AI message at 30 lines", () => {
    const errs = Array.from({ length: 35 }, (_, i) => ({
      path: `weeks[${i}]`,
      code: "x",
      message: "m",
    }));
    const text = messageForAi(errs, "en");
    expect(text.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(31);
    expect(text).toContain("…and 5 more.");
  });
});

describe("planToDraft / planPreview", () => {
  it("converts units to grams and ranges to columns", () => {
    const plan = sportPlanSchema.parse(EXAMPLE);
    const draft = planToDraft(plan, (n) => `key:${n}`);
    expect(draft.progression).toEqual({ type: "double", incrementG: 2500 });
    const press = draft.days[0]?.items[2];
    expect(press).toMatchObject({
      exerciseKey: "key:Standing Military Press",
      repsMin: 6,
      repsMax: 8,
      rirMin: 2,
      rirMax: 2,
      restS: 120,
      progression: {
        type: "linear",
        incrementG: 1250,
        every: "session",
        failAfter: 3,
        deloadPercent: 10,
      },
    });
    const plank = draft.days[3]?.items[4];
    expect(plank).toMatchObject({
      durationMinS: 40,
      durationMaxS: 60,
      repsMin: null,
      load: { kind: "bodyweight" },
    });
    const lb = planToDraft(
      { ...plan, units: "lb", progression: { type: "double", increment: 5 } },
      (n) => n,
    );
    expect(lb.progression).toEqual({ type: "double", incrementG: 2268 });
    const preview = planPreview(plan);
    expect(preview.totals).toMatchObject({ weeks: 6, days: 4, items: 23 });
    expect(preview.deloadWeeks).toEqual([6]);
    expect(preview.totals.exercises).toBe(21);
  });
});

describe("exercise name matching", () => {
  const match = buildMatcher(library);
  it("finds exact names, aliases and Ukrainian names", () => {
    expect(match("Barbell Squat")).toMatchObject({
      status: "exact",
      best: { key: "fedb:Barbell_Squat" },
    });
    expect(match("bench press").best?.key).toBe("fedb:Barbell_Bench_Press_-_Medium_Grip");
    expect(match("Жим штанги лежачи").status).toBe("exact");
    expect(match("Присідання зі штангою").best?.key).toBe("fedb:Barbell_Squat");
  });

  it("normalizes plural, BB/DB, hyphens and word order", () => {
    expect(nameTokens("DB Curls")).toEqual(["dumbbell", "curl"]);
    expect(match("Pull Ups")).toMatchObject({ best: { key: "fedb:Pullups" } });
    expect(match("Pull Ups").best?.confidence).toBeGreaterThanOrEqual(0.9);
    expect(match("Lying Leg Curl")).toMatchObject({
      status: "auto",
      best: { key: "fedb:Lying_Leg_Curls" },
    });
    expect(match("Hip Thrust Barbell")).toMatchObject({ best: { key: "fedb:Barbell_Hip_Thrust" } });
  });

  it("ranks plural and abbreviated forms to the right movement", () => {
    for (const name of ["DB Lateral Raises", "Dumbbell Lateral Raise"]) {
      expect(match(name)).toMatchObject({
        status: "auto",
        best: { key: "fedb:Side_Lateral_Raise", nameUk: "Махи гантелями в сторони" },
      });
    }
    // Те саме обладнання, інший рух: «Smith Machine» не тягне до присідань.
    for (const name of ["Smith Machine Shrug", "Smith Machine Shrugs"]) {
      const m = match(name);
      expect(m.best?.key).toMatch(/Shrug/);
      expect(m.candidates.map((c) => c.key)).not.toContain("fedb:Smith_Machine_Squat");
    }
    // Інше обладнання — лише вибір, кандидат з тим самим обладнанням першим.
    const cable = match("Cable Lateral Raise");
    expect(cable.status).toBe("choose");
    expect(cable.best?.key).toBe("fedb:Cable_Seated_Lateral_Raise");
    expect(match("Rear Delt Flyes").best?.key).toBe("fedb:Cable_Rear_Delt_Fly");
    expect(match("Skull Crushers").candidates.map((c) => c.key)).toContain(
      "fedb:EZ-Bar_Skullcrusher",
    );
    expect(nameTokens("Rear Delt Flyes")).toEqual(["rear", "delt", "fly"]);
  });

  it("offers candidates for similar names and create for unknown ones", () => {
    const db = match("DB Bench Press");
    expect(["auto", "choose"]).toContain(db.status);
    expect(db.candidates.map((c) => c.key)).toContain("fedb:Dumbbell_Bench_Press");
    const unknown = match("Cable Woodchopper Twist Deluxe", "Дроворуб на блоці");
    expect(unknown.status).not.toBe("exact");
    expect(match("Zercher Bulgarian Hover Thing").status).toBe("create");
    expect(match("Zercher Bulgarian Hover Thing").best).toBeNull();
    expect(matchExerciseName(library, "Romanian Deadlift").status).toBe("exact");
  });
});

describe("template", () => {
  const docBlock = (heading: string) => {
    const start = docTemplate.indexOf("````markdown\n", docTemplate.indexOf(heading));
    const end = docTemplate.indexOf("\n````", start + 13);
    return docTemplate.slice(start + 13, end);
  };

  it("is exactly the text from docs/sport/plan-template.md", () => {
    expect(PLAN_TEMPLATE_UK).toBe(docBlock("## Текст шаблону (v1)"));
    expect(PLAN_TEMPLATE_EN).toBe(docBlock("## Текст шаблону (v1, англійська)"));
  });

  it("fills placeholders and drops empty optional lines", () => {
    const md = renderTemplate("uk", {
      goal: "hypertrophy (мʼязова маса)",
      daysPerWeek: "4",
      minutes: "60",
      weekdays: weekdaysLabel([5, 1, 3], "uk"),
      equipment: "barbell, dumbbell",
      limits: "",
      experience: null,
      units: "kg",
      bests: bestsLabel([{ name: "Barbell Squat", e1rm: 120, load: 100, reps: 6, rir: 2 }], "kg"),
      lagging: null,
      exerciseList: "Barbell Squat; Leg Press",
      today: "2026-12-16",
    });
    expect(md).toContain("- Днів на тиждень: 4, до 60 хв на тренування; дні: пн, ср, пт");
    expect(md).toContain(
      "- Найкращі результати за 8 тижнів (розрахунковий 1ПМ): Barbell Squat: 120 kg (100×6 @RIR2)",
    );
    expect(md).not.toContain("Обмеження");
    expect(md).not.toContain("Досвід");
    expect(md).not.toContain("Підходів на тиждень");
    expect(md).not.toMatch(/\{\{\w+\}\}/);
    expect(md).toContain("Barbell Squat; Leg Press");
    expect(laggingLabel({ chest: 16, calves: 0, hamstrings: 7.2 })).toBe(
      "calves 0, hamstrings 7, chest 16",
    );
    expect(weekdaysLabel(undefined, "en")).toBe("any");
  });
});
