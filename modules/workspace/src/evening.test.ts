import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type DayPlanResult,
  type EveningReview,
  type TaskView,
  type WorkspaceCtx,
  workspaceCommands,
} from "./index";

// Понеділок 21 груд 2026, 21:30 Київ.
async function harness() {
  const now = Date.parse("2026-12-21T19:30:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const ctx: WorkspaceCtx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const add = async (title: string, input: Record<string, unknown> = {}) =>
    (await run<TaskView>("ws.task.add", { title, ...input })).id;
  const evening = async () => {
    const r = await run<EveningReview>("ws.day.evening");
    const names = (xs: TaskView[]) => xs.map((x) => x.title);
    return { r, tomorrow: names(r.tomorrow), left: names(r.left), inbox: names(r.inbox) };
  };
  return { run, add, evening };
}

describe("ws.day.evening", () => {
  it("splits open tasks into tomorrow, not done and inbox", async () => {
    const h = await harness();
    const p = await h.run<{ id: string }>("ws.project.add", { name: "Курси" });
    await h.add("Зустріч", { dueDate: "2026-12-22", dueTime: "10:00" });
    const moved = await h.add("Перенесена", { dueDate: "2026-12-20" });
    await h.run("ws.day.move", { taskId: moved, to: "tomorrow" });
    await h.add("Стара", { dueDate: "2026-12-18", priority: 1 });
    await h.add("Сьогоднішня", { dueDate: "2026-12-21", priority: 3 });
    const later = await h.add("На п'ятницю", { dueDate: "2026-12-21" });
    await h.run("ws.day.move", { taskId: later, to: "2026-12-25" });
    await h.add("Ідея");
    await h.add("Без дати, у проєкті", { projectId: p.id });
    await h.add("Через тиждень", { dueDate: "2026-12-28" });
    const finished = await h.add("Зроблена", { dueDate: "2026-12-21" });
    await h.run("ws.task.complete", { id: finished });

    const e = await h.evening();
    expect(e.r).toMatchObject({ date: "2026-12-21", target: "2026-12-22", skipped: [] });
    expect(e.tomorrow).toEqual(["Зустріч", "Перенесена"]);
    // Спершу сьогоднішні, навіть коли давніша важливіша.
    expect(e.left).toEqual(["Сьогоднішня", "Стара"]);
    expect(e.inbox).toEqual(["Ідея"]);
  });

  it("composes the day: picked tasks move, the rest stay open and out of the plan", async () => {
    const h = await harness();
    const meeting = await h.add("Зустріч", { dueDate: "2026-12-22", dueTime: "10:00" });
    const today = await h.add("Сьогоднішня", { dueDate: "2026-12-21" });
    const old = await h.add("Стара", { dueDate: "2026-12-18" });
    const idea = await h.add("Ідея");
    const plan = await h.run<DayPlanResult>("ws.day.compose", {
      date: "2026-12-22",
      add: [meeting, today, idea],
      drop: [old],
    });
    const planned = [...plan.items, ...plan.overflow].map((x) => x.taskId);
    expect(new Set(planned)).toEqual(new Set([meeting, today, idea]));
    expect(plan.items.find((x) => x.taskId === meeting)?.start).toBe("10:00");

    const e = await h.evening();
    expect(e.tomorrow[0]).toBe("Зустріч");
    expect(new Set(e.tomorrow)).toEqual(new Set(["Зустріч", "Сьогоднішня", "Ідея"]));
    expect(e.left).toEqual(["Стара"]);
    expect(e.r.skipped).toEqual([old]);
    const task = await h.run<TaskView>("ws.task.get", { id: today });
    expect(task).toMatchObject({ planDate: "2026-12-22", dueLocalDate: "2026-12-21" });

    // Передумав: стара повертається, ідея — ні.
    await h.run("ws.day.compose", { date: "2026-12-22", add: [old], drop: [idea] });
    const again = await h.evening();
    expect(again.r.skipped).toEqual([idea]);
    expect(again.tomorrow).toContain("Стара");
  });
});
