import { Registry } from "@study/commands";
import { openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type CompleteResult,
  type DayMoveResult,
  type DayPlanResult,
  type DayTemplateView,
  DEFAULT_TEMPLATE_KEYS,
  dayPlanId,
  type TaskView,
  uuidv5,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
} from "./index";

// Понеділок 21 груд 2026, 08:10 Київ.
async function harness(opts: { now?: string } = {}) {
  let now = Date.parse(opts.now ?? "2026-12-21T06:10:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: WorkspaceCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}, c: WorkspaceCtx = ctx): Promise<T> => {
    const r = await registry.invoke(id, input, c, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const dayRows = () => store.db.select().from(schema.wsDayPlan).all();
  return {
    store,
    ctx,
    registry,
    run,
    dayRows,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}
type H = Awaited<ReturnType<typeof harness>>;
const addTask = (h: H, input: Record<string, unknown>) => h.run<TaskView>("ws.task.add", input);
const expectCode = async (p: Promise<unknown>, code: string) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(WorkspaceError);
  expect((e as WorkspaceError).code).toBe(code);
};

describe("ws.day.setup / templates", () => {
  it("seeds Будні / Вихідні with deterministic ids, idempotently", async () => {
    const h = await harness();
    const r = await h.run<{ created: string[]; templates: DayTemplateView[] }>("ws.day.setup");
    const wd = await uuidv5(DEFAULT_TEMPLATE_KEYS.weekdays);
    const we = await uuidv5(DEFAULT_TEMPLATE_KEYS.weekend);
    expect(r.created).toEqual([wd, we]);
    expect(r.templates.map((t) => [t.name, t.weekdays, t.wakeTime])).toEqual([
      ["Будні", [1, 2, 3, 4, 5], "08:00"],
      ["Вихідні", [6, 7], "08:00"],
    ]);
    expect((await h.run<{ created: string[] }>("ws.day.setup")).created).toEqual([]);
    // Другий пристрій створює ті самі id — після синку LWW зливає їх.
    const other = await harness();
    expect((await other.run<{ created: string[] }>("ws.day.setup")).created).toEqual([wd, we]);

    // Видалений користувачем шаблон не повертається.
    await h.run("ws.day.template.delete", { id: we });
    expect((await h.run<{ created: string[] }>("ws.day.setup")).created).toEqual([]);
    expect(await h.run("ws.day.template.get", { date: "2026-12-26" })).toBeNull();
  });

  it("does not seed a default whose weekdays are already taken", async () => {
    const h = await harness();
    await h.run("ws.day.template.set", { name: "Мої будні", weekdays: [1, 2, 3, 4, 5] });
    const r = await h.run<{ created: string[] }>("ws.day.setup");
    expect(r.created).toEqual([await uuidv5(DEFAULT_TEMPLATE_KEYS.weekend)]);
  });

  it("set: create / patch; a weekday belongs to one template; blocks are validated", async () => {
    const h = await harness();
    await h.run("ws.day.setup");
    await expectCode(
      h.run("ws.day.template.set", { name: "Відрядження", weekdays: [3] }),
      "template_overlap",
    );
    const trip = await h.run<DayTemplateView>("ws.day.template.set", {
      name: "Відрядження",
      weekdays: [],
      blocks: [{ kind: "focus", start: "20:00", end: "21:00" }],
    });
    expect(trip.blocks[0]?.id).toMatch(/^b-/);
    expect(trip.quiet).toEqual({ start: "23:30", end: "08:00" });
    expect(trip.nudge.cooldownMin).toBe(20);
    await expectCode(
      h.run("ws.day.template.set", {
        id: trip.id,
        blocks: [
          { id: "a", kind: "focus", start: "10:00", end: "11:00" },
          { id: "b", kind: "work", start: "10:30", end: "12:00" },
        ],
      }),
      "invalid",
    );
    const patched = await h.run<DayTemplateView>("ws.day.template.set", {
      id: trip.id,
      wakeTime: "07:00",
      nudge: { maxPerDay: 3 },
    });
    expect([patched.wakeTime, patched.nudge.maxPerDay, patched.nudge.cooldownMin]).toEqual([
      "07:00",
      3,
      20,
    ]);
    await expectCode(h.run("ws.day.template.set", { id: trip.id }), "invalid");
  });

  it("block.add / update / delete", async () => {
    const h = await harness();
    await h.run("ws.day.setup");
    const wd = await uuidv5(DEFAULT_TEMPLATE_KEYS.weekdays);
    await expectCode(
      h.run("ws.day.template.block.add", {
        templateId: wd,
        block: { kind: "focus", start: "10:00", end: "11:00" },
      }),
      "invalid", // перетин з «Робота» 09:00–13:00
    );
    const t1 = await h.run<DayTemplateView>("ws.day.template.block.add", {
      templateId: wd,
      block: { id: "late", kind: "focus", start: "22:45", end: "23:15", projectIds: ["p"] },
    });
    expect(t1.blocks.find((b) => b.id === "late")).toMatchObject({ projectIds: ["p"] });
    const t2 = await h.run<DayTemplateView>("ws.day.template.block.update", {
      templateId: wd,
      blockId: "late",
      end: "23:25",
      projectIds: null,
      label: "Читання",
    });
    expect(t2.blocks.find((b) => b.id === "late")).toEqual({
      id: "late",
      kind: "focus",
      start: "22:45",
      end: "23:25",
      label: "Читання",
    });
    await expectCode(
      h.run("ws.day.template.block.update", { templateId: wd, blockId: "nope", end: "23:00" }),
      "not_found",
    );
    const t3 = await h.run<DayTemplateView>("ws.day.template.block.delete", {
      templateId: wd,
      blockId: "late",
    });
    expect(t3.blocks.some((b) => b.id === "late")).toBe(false);
  });
});

describe("task plan fields", () => {
  it("add / update estimate, planDate, planTime; time needs a date; due stays separate", async () => {
    const h = await harness();
    const t = await addTask(h, {
      title: "A",
      estimateMin: 45,
      planDate: "2026-12-22",
      planTime: "18:00",
    });
    expect([t.estimateMin, t.planDate, t.planTime, t.dueLocalDate]).toEqual([
      45,
      "2026-12-22",
      "18:00",
      null,
    ]);
    await expect(addTask(h, { title: "B", planTime: "10:00" })).rejects.toThrow(
      /planTime needs planDate/,
    );
    const moved = await h.run<TaskView>("ws.task.update", { id: t.id, planDate: "2026-12-23" });
    expect([moved.planDate, moved.planTime]).toEqual(["2026-12-23", null]);
    const cleared = await h.run<TaskView>("ws.task.update", {
      id: t.id,
      planDate: null,
      estimateMin: null,
    });
    expect([cleared.planDate, cleared.planTime, cleared.estimateMin]).toEqual([null, null, null]);
    await expect(h.run("ws.task.update", { id: t.id, planTime: "10:00" })).rejects.toThrow(
      /planTime needs planDate/,
    );
    await expect(addTask(h, { title: "C", estimateMin: 3 })).rejects.toThrow();
  });

  it("the next occurrence of a repeating task keeps the estimate but not the plan", async () => {
    const h = await harness();
    const t = await addTask(h, {
      title: "Daily",
      repeat: "FREQ=DAILY",
      dueDate: "2026-12-21",
      estimateMin: 20,
      planDate: "2026-12-21",
      planTime: "18:00",
    });
    const r = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect([r.next?.estimateMin, r.next?.planDate, r.next?.planTime]).toEqual([20, null, null]);
  });
});

describe("ws.day.plan", () => {
  it("seeds templates, plans the day and stores the snapshot only when it changed", async () => {
    const h = await harness();
    const a = await addTask(h, { title: "Звіт", dueDate: "2026-12-21", estimateMin: 60 });
    const plan = await h.run<DayPlanResult>("ws.day.plan");
    expect(plan.templateName).toBe("Будні");
    expect(plan.items.map((i) => [i.taskId, i.start, i.end])).toEqual([[a.id, "09:00", "10:00"]]);
    expect(plan.status).toBe("draft");
    const rows = await h.dayRows();
    expect(rows.map((r) => [r.id, r.localDate])).toEqual([
      [await dayPlanId("2026-12-21"), "2026-12-21"],
    ]);
    expect(JSON.parse(rows[0]?.itemsJson ?? "null").items).toHaveLength(1);
    const rev = rows[0]?.rev;
    await h.run("ws.day.plan");
    expect((await h.dayRows())[0]?.rev).toBe(rev);
  });

  it("agent reads the plan without writing anything", async () => {
    const h = await harness();
    await h.run("ws.day.setup");
    const r = await h.registry.invoke("ws.day.plan", {}, h.ctx, { caller: "agent" });
    expect(r.status).toBe("done");
    expect(await h.dayRows()).toEqual([]);
  });

  it("uses the Sport hook for the gym block", async () => {
    const h = await harness();
    const ctx: WorkspaceCtx = {
      ...h.ctx,
      sportDay: async (date) =>
        date === "2026-12-21" ? { minutes: 60, label: "Ноги · Sport" } : null,
    };
    const plan = await h.run<DayPlanResult>("ws.day.plan", {}, ctx);
    expect(plan.blocks.find((b) => b.kind === "gym")).toMatchObject({
      label: "Ноги · Sport",
      start: "18:45",
      end: "19:45",
    });
  });

  it("accept, day blocks override and reset, summary fallback / LLM text", async () => {
    const h = await harness();
    await addTask(h, { title: "X", planDate: "2026-12-21" });
    const accepted = await h.run<DayPlanResult>("ws.day.accept");
    expect([accepted.status, accepted.acceptedAt]).toEqual([
      "accepted",
      "2026-12-21T06:10:00.000Z",
    ]);

    const custom = await h.run<DayPlanResult>("ws.day.blocks.set", {
      date: "2026-12-21",
      blocks: [{ id: "only", kind: "focus", start: "16:00", end: "17:00", days: [2] }],
    });
    expect(custom.customBlocks).toBe(true);
    expect(custom.blocks.map((b) => b.id)).toEqual(["only"]);
    expect(custom.items[0]?.start).toBe("16:00");
    expect(custom.status).toBe("accepted");
    const reset = await h.run<DayPlanResult>("ws.day.blocks.set", {
      date: "2026-12-21",
      blocks: null,
    });
    expect(reset.customBlocks).toBe(false);
    expect(reset.items[0]?.start).toBe("09:00");

    const s1 = await h.run<{ summary: string; fallback: boolean }>("ws.day.summary");
    expect(s1).toMatchObject({ summary: "1 задача · 30 хв заплановано", fallback: true });
    const s2 = await h.run<{ summary: string; model: string | null }>("ws.day.summary", {
      text: "Головне — X о 09:00.",
      model: "gemini:gemini-flash-lite-latest",
    });
    expect(s2.model).toBe("gemini:gemini-flash-lite-latest");
    expect((await h.run<DayPlanResult>("ws.day.plan")).summary).toBe("Головне — X о 09:00.");
  });
});

describe("ws.day.move / skip / pin", () => {
  it("«На завтра» moves only the selected task's plan; the due date is not changed", async () => {
    const h = await harness();
    const a = await addTask(h, { title: "A", dueDate: "2026-12-21" });
    const b = await addTask(h, { title: "B", dueDate: "2026-12-21" });
    const r = await h.run<DayMoveResult>("ws.day.move", { taskId: a.id, to: "tomorrow" });
    expect([r.planDate, r.planTime, r.dueToday, r.task.dueLocalDate]).toEqual([
      "2026-12-22",
      null,
      true,
      "2026-12-21",
    ]);
    const today = await h.run<DayPlanResult>("ws.day.plan");
    expect(today.items.map((i) => i.taskId)).toEqual([b.id]);
    const tomorrow = await h.run<DayPlanResult>("ws.day.plan", { date: "2026-12-22" });
    // Прострочений на завтра термін не повертає A на сьогодні: план — на 22-ге.
    expect(tomorrow.items.map((i) => i.taskId)).toEqual([a.id]);
    expect((await h.run<TaskView>("ws.task.get", { id: b.id })).planDate).toBeNull();
  });

  it("to a date with time, earlier (today) and later (~1 h, rounded to 15 min)", async () => {
    const h = await harness();
    const a = await addTask(h, { title: "A", planDate: "2026-12-25" });
    const d = await h.run<DayMoveResult>("ws.day.move", {
      taskId: a.id,
      to: "2026-12-24",
      time: "10:00",
    });
    expect([d.planDate, d.planTime]).toEqual(["2026-12-24", "10:00"]);
    const e = await h.run<DayMoveResult>("ws.day.move", { taskId: a.id, to: "earlier" });
    expect([e.planDate, e.planTime]).toEqual(["2026-12-21", null]);
    const l = await h.run<DayMoveResult>("ws.day.move", { taskId: a.id, to: "later" });
    expect([l.planDate, l.planTime]).toEqual(["2026-12-21", "09:15"]);
    h.setNow("2026-12-21T21:30:00Z"); // 23:30 Київ → «пізніше» вже завтра
    const n = await h.run<DayMoveResult>("ws.day.move", { taskId: a.id, to: "later" });
    expect([n.planDate, n.planTime]).toEqual(["2026-12-22", null]);
  });

  it("skip / unskip for one day; moving onto a skipped day un-skips; closed tasks can't move", async () => {
    const h = await harness();
    const a = await addTask(h, { title: "A", dueDate: "2026-12-21" });
    await h.run("ws.day.skip", { taskId: a.id });
    await h.run("ws.day.skip", { taskId: a.id });
    let plan = await h.run<DayPlanResult>("ws.day.plan");
    expect(plan.items).toEqual([]);
    expect(plan.skipped.map((s) => s.taskId)).toEqual([a.id]);
    expect((await h.run<TaskView>("ws.task.get", { id: a.id })).status).toBe("todo");
    await h.run("ws.day.unskip", { taskId: a.id });
    plan = await h.run<DayPlanResult>("ws.day.plan");
    expect(plan.items.map((i) => i.taskId)).toEqual([a.id]);

    await h.run("ws.day.skip", { taskId: a.id });
    await h.run("ws.day.move", { taskId: a.id, to: "earlier" });
    plan = await h.run<DayPlanResult>("ws.day.plan");
    expect(plan.items.map((i) => i.taskId)).toEqual([a.id]);

    await h.run("ws.task.complete", { id: a.id });
    await expectCode(h.run("ws.day.move", { taskId: a.id, to: "tomorrow" }), "conflict");
  });

  it("pin at a time or now (rounded down to 5 min)", async () => {
    const h = await harness({ now: "2026-12-21T08:13:00Z" }); // 10:13 Київ
    const a = await addTask(h, { title: "A" });
    const p = await h.run<DayMoveResult>("ws.day.pin", { taskId: a.id, time: "now" });
    expect([p.planDate, p.planTime]).toEqual(["2026-12-21", "10:10"]);
    const plan = await h.run<DayPlanResult>("ws.day.plan");
    expect(plan.items.map((i) => [i.taskId, i.start, i.pinned])).toEqual([[a.id, "10:10", true]]);
    const q = await h.run<DayMoveResult>("ws.day.pin", {
      taskId: a.id,
      date: "2026-12-23",
      time: "16:00",
    });
    expect([q.planDate, q.planTime]).toEqual(["2026-12-23", "16:00"]);
  });

  it("agent calls of ws.day.* mutations become proposals and change nothing", async () => {
    const h = await harness();
    const a = await addTask(h, { title: "A", dueDate: "2026-12-21" });
    for (const [id, input] of [
      ["ws.day.move", { taskId: a.id, to: "tomorrow" }],
      ["ws.day.skip", { taskId: a.id }],
      ["ws.day.pin", { taskId: a.id, time: "16:00" }],
      ["ws.day.template.set", { name: "X", weekdays: [] }],
    ] as const) {
      const r = await h.registry.invoke(id, input, h.ctx, { caller: "agent" });
      expect(r.status).toBe("proposed");
    }
    const t = await h.run<TaskView>("ws.task.get", { id: a.id });
    expect([t.planDate, t.planTime]).toEqual([null, null]);
    expect(await h.dayRows()).toEqual([]);
    expect(
      await h.store.db
        .select()
        .from(schema.wsDayTemplate)
        .where(eq(schema.wsDayTemplate.name, "X"))
        .all(),
    ).toEqual([]);
  });
});
