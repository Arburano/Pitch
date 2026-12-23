import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Registry } from "@study/commands";
import { openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type ExerciseView,
  type ImportResult,
  type PlanDetail,
  type PlanPreview,
  type SportCtx,
  STARTER_IDS,
  sportCommands,
  starterPlan,
  type ValidateResult,
} from "./index";
import { checkPlanText } from "./logic/planCheck";

const DOCS = join(import.meta.dirname, "../../../docs/sport");
const EXAMPLE = JSON.parse(readFileSync(join(DOCS, "sport-plan.schema.json"), "utf8")).examples[0];

async function harness(nowIso = "2026-12-16T08:00:00Z") {
  let now = Date.parse(nowIso);
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: SportCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(sportCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  await run("sport.setup");
  return {
    store,
    ctx,
    registry,
    run,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

const reply = (plan: unknown) =>
  `Here is your plan! I focused on compound lifts.\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n\nLet me know if you want changes.`;

/** Невеликий план з назвами різної точності. */
function messyPlan() {
  return {
    format: "lifeos.sport-plan",
    version: 1,
    name: "Two Day Test",
    units: "kg",
    lengthWeeks: 2,
    daysPerWeek: 2,
    progression: { type: "double", increment: "2.5" },
    weeks: [{ week: 1 }, { week: 2, deload: true }],
    days: [
      {
        key: "a",
        name: "A",
        weekday: 1,
        exercises: [
          { exercise: "Barbell Squat", sets: 3, reps: "5-7", rpe: 8, restSec: 180 },
          { exercise: "Жим штанги лежачи", sets: 3, reps: "6-8", rir: 2, restSec: 150 },
          { exercise: "Lying Leg Curl", sets: 2, reps: 12, rir: 1, restSec: 60 },
        ],
      },
      {
        key: "b",
        name: "B",
        weekday: 4,
        exercises: [
          { exercise: "Barbell Squat", sets: 2, reps: 8, rir: 2, restSec: 180 },
          {
            exercise: "Zercher Bulgarian Hover Thing",
            exerciseUk: "Дивна вправа",
            sets: 3,
            durationSec: "20-30",
            restSec: 60,
          },
        ],
      },
    ],
  };
}

describe("sport.plan.template", () => {
  it("fills the user's context and never leaks body data", async () => {
    const h = await harness();
    // Тренування 2 тижні тому: присід 100×6 @RIR2, вага тіла 82 кг.
    h.setNow("2026-12-02T07:00:00Z");
    await h.run("sport.workout.start", { free: true });
    await h.run("sport.set.log", {
      exerciseKey: "fedb:Barbell_Squat",
      weight: 100,
      reps: 6,
      rir: 2,
      bodyweightG: 82_000,
    });
    await h.run("sport.set.log", { exerciseKey: "fedb:Pullups", reps: 8, bodyweightG: 82_000 });
    await h.run("sport.workout.finish");
    h.setNow("2026-12-16T08:00:00Z");

    const out = await h.run<{ markdown: string; fileName: string }>("sport.plan.template", {
      goal: "strength",
      daysPerWeek: 4,
      sessionMinutes: 75,
      equipment: ["barbell", "dumbbell"],
      limitations: "ліве плече — без жиму за голову",
      includeBests: true,
      includeLagging: true,
      weekdays: [1, 2, 4, 5],
    });
    expect(out.fileName).toBe("sport-plan-template-2026-12-16.md");
    const md = out.markdown;
    expect(md.startsWith("# Склади мені план силових тренувань")).toBe(true);
    expect(md).toContain("- Ціль: strength (сила)");
    expect(md).toContain("- Днів на тиждень: 4, до 75 хв на тренування; дні: пн, вт, чт, пт");
    expect(md).toContain("- Обладнання: barbell, dumbbell");
    expect(md).toContain("- Обмеження й травми: ліве плече — без жиму за голову");
    expect(md).toContain("- Одиниці ваги: kg");
    expect(md).toContain("розрахунковий 1ПМ): Barbell Squat: 126.7 kg (100×6 @RIR2)");
    expect(md).toContain("- Досвід: 1 тижн. з тренуваннями за останній рік");
    expect(md).toContain(
      "- Підходів на тиждень по мʼязах за 4 тижні: abs 0, adductors 0, biceps 0,",
    );
    expect(md).toContain("lats 0.5, quads 0.5\n");
    expect(md).toContain("- Сьогодні: 2026-12-16");
    expect(md).not.toMatch(/\{\{\w+\}\}/);
    expect(md).not.toContain("82");
    // Бібліотека: до 150 назв, лише вибране обладнання й вага тіла.
    const list = md.split("## Вправи, які є в моїй бібліотеці\n\n")[1]?.split("\n")[0] ?? "";
    const names = list.split("; ");
    expect(names.length).toBeLessThanOrEqual(150);
    expect(names).toContain("Barbell Squat");
    expect(names).not.toContain("Seated Cable Rows");
    expect(md).toContain('"format": "lifeos.sport-plan"');
  });

  it("drops optional lines without history and speaks English", async () => {
    const h = await harness();
    const { markdown } = await h.run<{ markdown: string }>("sport.plan.template", {
      language: "en",
      includeBests: true,
    });
    expect(markdown.startsWith("# Write me a strength training plan")).toBe(true);
    expect(markdown).toContain("- Goal: hypertrophy (muscle size)");
    expect(markdown).toContain("days: any");
    expect(markdown).toContain("- Equipment: any (full gym)");
    for (const gone of ["Limitations", "Experience", "Best results", "Work sets per week"]) {
      expect(markdown).not.toContain(`- ${gone}`);
    }
    expect(markdown).toContain("Seated Cable Rows");
  });
});

describe("sport.plan.import.validate", () => {
  it("returns fixes, preview and name matches for a messy reply", async () => {
    const h = await harness();
    const r = await h.run<ValidateResult>("sport.plan.import.validate", {
      text: reply(messyPlan()),
    });
    expect(r.ok).toBe(true);
    expect(r.fixes.map((f) => f.code)).toEqual(
      expect.arrayContaining(["number_string", "range_string", "rpe_to_rir"]),
    );
    expect(r.fixes.find((f) => f.code === "rpe_to_rir")?.text).toBe("RPE → RIR (RIR = 10 − RPE)");
    expect(r.preview).toMatchObject({
      name: "Two Day Test",
      totals: { days: 2, items: 5, exercises: 4, setsPerWeek: 13 },
      deloadWeeks: [2],
    });
    const byName = Object.fromEntries(r.mapping.map((m) => [m.name, m]));
    expect(byName["Barbell Squat"]).toMatchObject({ status: "exact", occurrences: 2 });
    expect(byName["Жим штанги лежачи"]).toMatchObject({
      status: "exact",
      best: { key: "fedb:Barbell_Bench_Press_-_Medium_Grip" },
    });
    expect(byName["Lying Leg Curl"]).toMatchObject({
      status: "auto",
      best: { key: "fedb:Lying_Leg_Curls" },
    });
    expect(byName["Zercher Bulgarian Hover Thing"]).toMatchObject({ status: "create", best: null });
  });

  it("returns errors and the AI message in the chosen language", async () => {
    const h = await harness();
    const p = messyPlan();
    (p.days[0]?.exercises[1] as Record<string, unknown>).reps = { min: 10, max: 8 };
    const r = await h.run<ValidateResult>("sport.plan.import.validate", {
      text: reply(p),
      language: "en",
    });
    expect(r.ok).toBe(false);
    expect(r.preview).toBeNull();
    expect(r.mapping).toEqual([]);
    expect(r.messageForAi).toBe(
      "The app did not accept the plan. Fix only these places and return the full JSON again as one ```json block:\n\n" +
        "- days[0].exercises[1].reps — min 10 is greater than max 8.\n",
    );
  });
});

describe("sport.plan.import", () => {
  it("stores the plan with the original text, creates customs and aliases, activates", async () => {
    const h = await harness();
    const text = reply(messyPlan());
    const r = await h.run<ImportResult>("sport.plan.import", {
      text,
      activate: true,
      startDate: "2026-12-21",
    });
    expect(r.activated).toBe(true);
    expect(r.plan).toMatchObject({
      name: "Two Day Test",
      source: "llm",
      status: "active",
      startDate: "2026-12-21",
      lengthWeeks: 2,
      daysPerWeek: 2,
      progression: { type: "double", incrementG: 2500 },
      sourceText: text,
    });
    expect(r.plan.weeks).toEqual([{ week: 1 }, { week: 2, deload: true }]);
    const [a, b] = r.plan.days;
    expect(a?.items.map((i) => i.exerciseKey)).toEqual([
      "fedb:Barbell_Squat",
      "fedb:Barbell_Bench_Press_-_Medium_Grip",
      "fedb:Lying_Leg_Curls",
    ]);
    expect(a?.items[0]).toMatchObject({
      repsMin: 5,
      repsMax: 7,
      rirMin: 2,
      rirMax: 2,
      restS: 180,
      ord: 0,
    });
    expect(r.created).toHaveLength(1);
    const custom = b?.items[1];
    expect(custom?.exerciseKey).toBe(r.created[0]?.key);
    expect(custom).toMatchObject({ durationMinS: 20, durationMaxS: 30, repsMin: null });
    const ex = await h.run<ExerciseView>("sport.exercise.get", { key: custom?.exerciseKey });
    expect(ex).toMatchObject({
      source: "custom",
      name: "Zercher Bulgarian Hover Thing",
      nameUk: "Дивна вправа",
      mode: "time",
      primary: [],
    });
    expect(r.aliased).toEqual([{ key: "fedb:Lying_Leg_Curls", alias: "Lying Leg Curl" }]);
    const curl = await h.run<ExerciseView>("sport.exercise.get", { key: "fedb:Lying_Leg_Curls" });
    expect(curl.aliases).toContain("Lying Leg Curl");
    // Повторний імпорт тієї самої відповіді: своя вправа вже є — точний збіг, нової не створює.
    const again = await h.run<ImportResult>("sport.plan.import", { text });
    expect(again.created).toEqual([]);
    expect(again.plan.status).toBe("draft");
    expect(again.plan.days[1]?.items[1]?.exerciseKey).toBe(r.created[0]?.key);
    const raw = await h.store.db.select().from(schema.spPlan).all();
    expect(raw.every((p) => p.sourceText === text)).toBe(true);
  });

  it("follows the mapping and asks for a choice on ambiguous names", async () => {
    const h = await harness();
    const p = messyPlan();
    p.days[1]?.exercises.splice(
      1,
      1,
      { exercise: "Skull Crushers", sets: 3, reps: "10-12", rir: 1, restSec: 75 } as never,
      { exercise: "DB Bench Press", sets: 3, reps: "8-10", rir: 2, restSec: 90 } as never,
    );
    const text = reply(p);
    const v = await h.run<ValidateResult>("sport.plan.import.validate", { text });
    const skull = v.mapping.find((m) => m.name === "Skull Crushers");
    expect(skull?.status).toBe("choose");
    expect(skull?.candidates.map((c) => c.key)).toContain("fedb:EZ-Bar_Skullcrusher");
    expect(v.mapping.find((m) => m.name === "DB Bench Press")).toMatchObject({
      status: "auto",
      best: { key: "fedb:Dumbbell_Bench_Press", confidence: 0.95 },
    });
    await expect(h.run("sport.plan.import", { text })).rejects.toThrow(
      /Choose an exercise.*"Skull Crushers": fedb:Band_Skull_Crusher/s,
    );
    expect(await h.run<unknown[]>("sport.plan.list")).toEqual([]);
    const r = await h.run<ImportResult>("sport.plan.import", {
      text,
      mapping: {
        "skull crushers": "fedb:EZ-Bar_Skullcrusher",
        "Barbell Squat": { key: "fedb:Front_Barbell_Squat" },
        "Lying Leg Curl": {
          create: { name: "Nordic Curl Machine", primary: ["hamstrings"], equipment: "machine" },
        },
      },
    });
    const keys = r.plan.days.flatMap((d) => d.items.map((i) => i.exerciseKey));
    expect(keys).toEqual(
      expect.arrayContaining(["fedb:EZ-Bar_Skullcrusher", "fedb:Dumbbell_Bench_Press"]),
    );
    expect(keys.filter((k) => k === "fedb:Front_Barbell_Squat")).toHaveLength(2);
    expect(r.created).toEqual([
      { name: "Nordic Curl Machine", key: expect.stringMatching(/^custom:/) },
    ]);
    expect(r.aliased).toEqual(
      expect.arrayContaining([
        { key: "fedb:EZ-Bar_Skullcrusher", alias: "Skull Crushers" },
        { key: "fedb:Dumbbell_Bench_Press", alias: "DB Bench Press" },
        { key: "fedb:Front_Barbell_Squat", alias: "Barbell Squat" },
      ]),
    );
    await expect(
      h.run("sport.plan.import", { text, mapping: { "Barbell Squat": "fedb:Nope" } }),
    ).rejects.toThrow(/not found/);
  });

  it("rejects an invalid reply without writing anything", async () => {
    const h = await harness();
    const before = await h.store.db.select().from(schema.spExercise).all();
    await expect(
      h.run("sport.plan.import", {
        text: reply(messyPlan()).replace('"weekday": 4', '"weekday": 1'),
      }),
    ).rejects.toThrow(/Plan is not valid:\n- days\[1\]\.weekday/);
    expect(await h.store.db.select().from(schema.spPlan).all()).toEqual([]);
    expect(await h.store.db.select().from(schema.spExercise).all()).toEqual(before);
  });

  it("imports the schema example and turns agent calls into proposals", async () => {
    const h = await harness();
    const text = reply(EXAMPLE);
    const proposed = await h.registry.invoke("sport.plan.import", { text }, h.ctx, {
      caller: "agent",
    });
    expect(proposed.status).toBe("proposed");
    expect(await h.run<unknown[]>("sport.plan.list")).toEqual([]);
    if (proposed.status !== "proposed") return;
    const applied = (await h.registry.apply(proposed.proposal.id, h.ctx)) as ImportResult;
    expect(applied.plan).toMatchObject({
      source: "agent",
      status: "draft",
      lengthWeeks: 6,
      daysPerWeek: 4,
    });
    expect(applied.created).toEqual([]);
    expect(applied.plan.days.map((d) => d.items.length)).toEqual([7, 5, 6, 5]);
    const starter = await h.registry.invoke("sport.plan.starter.create", { id: "5x5" }, h.ctx, {
      caller: "agent",
    });
    expect(starter.status).toBe("proposed");
    const tools = h.registry.toolDefinitions("sport").map((t) => t.name);
    expect(tools).toEqual(
      expect.arrayContaining([
        "sport__plan__template",
        "sport__plan__import__validate",
        "sport__plan__import",
        "sport__plan__starter__list",
        "sport__plan__starter__create",
      ]),
    );
  });
});

describe("starter plans", () => {
  it.each(STARTER_IDS)("%s is a valid lifeos.sport-plan with exact library names", async (id) => {
    const h = await harness();
    const raw = readFileSync(join(import.meta.dirname, `../data/starters/${id}.json`), "utf8");
    const check = checkPlanText(raw);
    expect(check.errors).toEqual([]);
    expect(check.fixes).toEqual([]);
    const v = await h.run<ValidateResult>("sport.plan.import.validate", { text: raw });
    expect(v.mapping.filter((m) => m.status !== "exact").map((m) => m.name)).toEqual([]);
    expect(starterPlan(id).format).toBe("lifeos.sport-plan");
  });

  it("lists four starters and creates one in the user's units", async () => {
    const h = await harness();
    const list =
      await h.run<({ id: string; notes: string | null } & PlanPreview)[]>(
        "sport.plan.starter.list",
      );
    expect(list.map((s) => s.id)).toEqual(["full-body", "upper-lower", "push-pull-legs", "5x5"]);
    expect(list.map((s) => s.nameUk)).toEqual(["Усе тіло", "Верх/Низ", "Жим/Тяга/Ноги", "5×5"]);
    expect(list.every((s) => s.notes)).toBe(true);

    const plan = await h.run<PlanDetail>("sport.plan.starter.create", {
      id: "upper-lower",
      activate: true,
    });
    expect(plan).toMatchObject({
      source: "starter",
      status: "active",
      units: "kg",
      sourceText: null,
      daysPerWeek: 4,
    });
    expect(plan.days.map((d) => d.weekday)).toEqual([1, 2, 4, 5]);

    await h.run("sport.settings.set", { key: "units", value: "lb" });
    const five = await h.run<PlanDetail>("sport.plan.starter.create", { id: "5x5" });
    expect(five).toMatchObject({
      units: "lb",
      status: "draft",
      progression: { type: "linear", incrementG: 2268 },
    });
    expect(five.days[1]?.items[2]?.progression).toMatchObject({ type: "linear", incrementG: 4536 });
    expect(five.days.map((d) => d.weekday)).toEqual([null, null]);
  });
});
