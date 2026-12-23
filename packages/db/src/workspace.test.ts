import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createRepository, openStore, pendingCount, SYNCED_TABLES, schema } from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

describe("workspace tables", () => {
  it("registers ws_project and ws_task as lww", () => {
    expect(SYNCED_TABLES.ws_project.mode).toBe("lww");
    expect(SYNCED_TABLES.ws_task.mode).toBe("lww");
  });

  it("inserts with defaults and soft-deletes", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const projects = createRepository(store, schema.wsProject);
    const tasks = createRepository(store, schema.wsTask);

    const p = await projects.insert({ name: "Thesis" });
    expect(p.status).toBe("active");
    expect(p.goal).toBeNull();

    const t = await tasks.insert({ title: "Inbox task" });
    expect(t.projectId).toBeNull();
    expect(t.status).toBe("todo");
    expect(t.priority).toBe(4);
    expect(t.source).toBe("user");
    expect(t.remindersJson).toBe("[]");
    expect(await pendingCount(store)).toBe(2);

    expect(await tasks.remove(t.id)).toBe(true);
    expect(await tasks.get(t.id)).toBeUndefined();
    const raw = await store.db.select().from(schema.wsTask).all();
    expect(raw).toHaveLength(1);
    expect(raw[0]?.isDeleted).toBe(true);
  });

  it("queries today's tasks by due_local_date", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const p = await createRepository(store, schema.wsProject).insert({ name: "P" });
    const tasks = createRepository(store, schema.wsTask);
    await tasks.insert({ title: "today", projectId: p.id, dueLocalDate: "2026-12-13" });
    await tasks.insert({ title: "later", projectId: p.id, dueLocalDate: "2026-12-14" });
    await tasks.insert({ title: "none" });
    const done = await tasks.insert({ title: "done", dueLocalDate: "2026-12-13" });
    await tasks.update(done.id, { status: "done", completedAt: 1 });

    const rows = await store.db
      .select()
      .from(schema.wsTask)
      .where(
        and(
          eq(schema.wsTask.dueLocalDate, "2026-12-13"),
          eq(schema.wsTask.status, "todo"),
          eq(schema.wsTask.isDeleted, false),
        ),
      )
      .all();
    expect(rows.map((r) => r.title)).toEqual(["today"]);
  });

  it("roundtrips JSON columns", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const tasks = createRepository(store, schema.wsTask);
    const checklist = [{ id: "c1", text: "Step", done: false }];
    const links = [{ kind: "note", ref: "notes/a.md", title: "A" }];
    const t = await tasks.insert({
      title: "json",
      dueAt: "2026-12-13T09:00:00.000Z",
      dueLocalDate: "2026-12-13",
      dueLocalTime: "11:00",
      timeZone: "Europe/Kyiv",
      remindersJson: JSON.stringify([0, 30, 60]),
      checklistJson: JSON.stringify(checklist),
      linksJson: JSON.stringify(links),
      repeatRule: "FREQ=WEEKLY;BYDAY=MO",
    });
    const got = await tasks.get(t.id);
    expect(JSON.parse(got?.remindersJson ?? "")).toEqual([0, 30, 60]);
    expect(JSON.parse(got?.checklistJson ?? "")).toEqual(checklist);
    expect(JSON.parse(got?.linksJson ?? "")).toEqual(links);
    expect(got?.dueLocalTime).toBe("11:00");
  });

  it("registers ws_time_entry as lww and applies defaults", async () => {
    expect(SYNCED_TABLES.ws_time_entry.mode).toBe("lww");
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const entries = createRepository(store, schema.wsTimeEntry);
    const e = await entries.insert({
      kind: "pomodoro",
      plannedMinutes: 25,
      startedAt: "2026-12-14T10:00:00.000Z",
    });
    expect(e).toMatchObject({
      taskId: null,
      projectId: null,
      endedAt: null,
      pausedAt: null,
      pausedMs: 0,
      note: null,
      source: "user",
    });
    expect(await pendingCount(store)).toBe(1);
    await entries.update(e.id, { pausedAt: "2026-12-14T10:10:00.000Z" });
    await entries.update(e.id, {
      pausedAt: null,
      pausedMs: 60000,
      endedAt: "2026-12-14T10:30:00.000Z",
    });
    expect(await entries.get(e.id)).toMatchObject({
      pausedMs: 60000,
      endedAt: "2026-12-14T10:30:00.000Z",
    });
    expect(await entries.remove(e.id)).toBe(true);
    expect(await entries.list()).toHaveLength(0);
  });

  it("day template, day plan and task plan fields (migration 0010)", async () => {
    expect(SYNCED_TABLES.ws_day_template.mode).toBe("lww");
    expect(SYNCED_TABLES.ws_day_plan.mode).toBe("lww");
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const templates = createRepository(store, schema.wsDayTemplate);
    const t = await templates.insert({ name: "Будні" });
    expect(t).toMatchObject({
      weekdaysJson: "[]",
      wakeTime: "08:00",
      sleepTime: "23:30",
      morningOffsetMin: 10,
      blocksJson: "[]",
      quietJson: "{}",
      nudgeJson: "{}",
      sortKey: "",
    });
    const plans = createRepository(store, schema.wsDayPlan);
    const p = await plans.insert({ localDate: "2026-12-21" });
    expect(p).toMatchObject({
      templateId: null,
      blocksJson: null,
      skipJson: "[]",
      itemsJson: null,
      status: "draft",
      acceptedAt: null,
      summary: null,
      summaryModel: null,
    });
    const task = await createRepository(store, schema.wsTask).insert({
      title: "x",
      estimateMin: 45,
      planDate: "2026-12-21",
      planTime: "18:00",
    });
    expect([task.estimateMin, task.planDate, task.planTime]).toEqual([45, "2026-12-21", "18:00"]);
    const bare = await createRepository(store, schema.wsTask).insert({ title: "y" });
    expect([bare.estimateMin, bare.planDate, bare.planTime]).toEqual([null, null, null]);
    expect(await pendingCount(store)).toBe(4);
  });
});
