import { proposalObjectId, Registry } from "@study/commands";
import { openStore, pendingCount, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type CompleteResult,
  type Project,
  type ProjectWithStats,
  type QuickResult,
  type ReviewSummary,
  type TaskView,
  type TodayResult,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
} from "./index";

async function harness(opts: { now?: string; timeZone?: string; deviceKind?: string } = {}) {
  let now = Date.parse(opts.now ?? "2026-12-13T10:00:00Z"); // нд, 12:00 Київ
  const store = await openStore(createNodeExecutor(), {
    deviceKind: opts.deviceKind ?? "pc",
    now: () => now,
  });
  const ctx: WorkspaceCtx = {
    store,
    now: () => new Date(now),
    timeZone: opts.timeZone ?? "Europe/Kyiv",
  };
  const registry = new Registry(workspaceCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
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

type H = Awaited<ReturnType<typeof harness>>;
const addTask = (h: H, input: Record<string, unknown>) => h.run<TaskView>("ws.task.add", input);

describe("commands", () => {
  it("marks every mutating command; agent calls become proposals", async () => {
    const h = await harness();
    const mutating = workspaceCommands.filter((c) => c.mutates).map((c) => c.id);
    expect(mutating.sort()).toEqual(
      [
        "ws.agent.add",
        "ws.agent.delete",
        "ws.agent.update",
        "ws.checkin.add",
        "ws.checkin.clear",
        "ws.day.accept",
        "ws.day.blocks.set",
        "ws.day.compose",
        "ws.day.move",
        "ws.day.pin",
        "ws.day.setup",
        "ws.day.skip",
        "ws.day.summary",
        "ws.day.template.block.add",
        "ws.day.template.block.delete",
        "ws.day.template.block.update",
        "ws.day.template.delete",
        "ws.day.template.set",
        "ws.day.unskip",
        "ws.focus.set",
        "ws.goal.add",
        "ws.goal.delete",
        "ws.goal.update",
        "ws.project.add",
        "ws.project.archive",
        "ws.project.delete",
        "ws.project.restore",
        "ws.project.update",
        "ws.settings.set",
        "ws.task.add",
        "ws.task.complete",
        "ws.task.delete",
        "ws.task.move",
        "ws.task.quick",
        "ws.task.relink",
        "ws.task.reopen",
        "ws.task.reorder",
        "ws.task.update",
        "ws.timer.add",
        "ws.timer.delete",
        "ws.timer.pause",
        "ws.timer.resume",
        "ws.timer.start",
        "ws.timer.stop",
        "ws.usage.category.set",
        "ws.usage.import",
        "ws.usage.settings.set",
      ].sort(),
    );
    const r = await h.registry.invoke("ws.task.add", { title: "x" }, h.ctx, { caller: "agent" });
    expect(r.status).toBe("proposed");
    expect(await h.run<TaskView[]>("ws.task.list")).toEqual([]);
    const read = await h.registry.invoke("ws.today", {}, h.ctx, { caller: "agent" });
    expect(read.status).toBe("done");
    const parse = await h.registry.invoke("ws.task.parse", { text: "завтра x" }, h.ctx, {
      caller: "agent",
    });
    expect(parse.status).toBe("done");
  });

  it("marks tasks created by the agent as source agent", async () => {
    const h = await harness();
    const agentCtx: WorkspaceCtx = { ...h.ctx, caller: "agent" };
    const viaAgent = async (id: string, input: unknown) => {
      const r = await h.registry.invoke(id, input, agentCtx, { caller: "agent", confirmed: true });
      if (r.status !== "done") throw new Error("not done");
      return r.output;
    };
    const added = (await viaAgent("ws.task.add", { title: "a", source: "user" })) as TaskView;
    expect(added.source).toBe("agent");
    const quick = (await viaAgent("ws.task.quick", { text: "завтра b" })) as { task: TaskView };
    expect(quick.task.source).toBe("agent");
    const user = await h.run<{ task: TaskView }>("ws.task.quick", { text: "завтра c" });
    expect(user.task.source).toBe("quick");
    expect((await addTask(h, { title: "d" })).source).toBe("user");
  });
});

describe("ws.project.*", () => {
  it("adds, lists with counts and the next due task, updates and archives", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", {
      name: "Minecraft Rust",
      goal: "Прототип світу",
      notesFolder: "Minecraft Rust",
    });
    expect(p).toMatchObject({ status: "active", goal: "Прототип світу", sortKey: "" });
    h.setNow("2026-12-13T10:01:00Z");
    const other = await h.run<Project>("ws.project.add", { name: "Ремонт", status: "paused" });

    await addTask(h, { title: "a", projectId: p.id, dueDate: "2026-12-20" });
    const soon = await addTask(h, { title: "b", projectId: p.id, dueDate: "2026-12-15" });
    await addTask(h, { title: "c", projectId: p.id });
    const done = await addTask(h, { title: "d", projectId: p.id, dueDate: "2026-12-01" });
    await h.run("ws.task.complete", { id: done.id });
    const cancelled = await addTask(h, { title: "e", projectId: p.id });
    await h.run("ws.task.update", { id: cancelled.id, status: "cancelled" });

    const list = await h.run<ProjectWithStats[]>("ws.project.list");
    expect(list.map((x) => x.name)).toEqual(["Minecraft Rust", "Ремонт"]);
    // «Сьогодні» — 13 груд: «d» (1 груд) виконана, тож не прострочена.
    expect(list[0]?.counts).toEqual({ total: 4, done: 1, open: 3, overdue: 0 });
    expect(list[0]?.lastActivityAt).toBeGreaterThanOrEqual(p.updatedAt);
    expect(list[0]?.nextTask?.id).toBe(soon.id);
    expect(list[1]).toMatchObject({
      counts: { total: 0, done: 0, open: 0, overdue: 0 },
      nextTask: null,
    });

    const got = await h.run<ProjectWithStats>("ws.project.get", { id: p.id });
    expect(got.counts.open).toBe(3);

    const upd = await h.run<Project>("ws.project.update", {
      id: other.id,
      goal: "Кухня",
      dueDate: "2027-03-01",
    });
    expect(upd).toMatchObject({ goal: "Кухня", dueDate: "2027-03-01", status: "paused" });
    await expect(h.run("ws.project.update", { id: other.id })).rejects.toThrow(WorkspaceError);

    const arch = await h.run<Project>("ws.project.archive", { id: other.id });
    expect(arch.status).toBe("done");
    expect((await h.run<ProjectWithStats[]>("ws.project.list")).map((x) => x.id)).toEqual([p.id]);
    expect(await h.run<ProjectWithStats[]>("ws.project.list", { all: true })).toHaveLength(2);
    expect(
      (await h.run<ProjectWithStats[]>("ws.project.list", { status: "done" })).map((x) => x.id),
    ).toEqual([other.id]);
    await expect(h.run("ws.project.get", { id: "nope" })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("ws.project names, delete and restore", () => {
  it("keeps names unique without case among live projects", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "Minecraft Rust" });
    await expect(h.run("ws.project.add", { name: "  minecraft rust " })).rejects.toMatchObject({
      code: "duplicate",
    });
    const other = await h.run<Project>("ws.project.add", { name: "Ремонт" });
    await expect(
      h.run("ws.project.update", { id: other.id, name: "MINECRAFT RUST" }),
    ).rejects.toMatchObject({ code: "duplicate" });
    // Сам із собою не конфліктує (зміна регістру).
    expect(
      (await h.run<Project>("ws.project.update", { id: p.id, name: "Minecraft rust" })).name,
    ).toBe("Minecraft rust");
    await h.run("ws.project.delete", { id: other.id, tasks: "move" });
    // Видалений проєкт назву не тримає.
    expect((await h.run<Project>("ws.project.add", { name: "ремонт" })).name).toBe("ремонт");
  });

  it("delete with move sends tasks to the inbox; restore brings them back", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const a = await addTask(h, { title: "a", projectId: p.id });
    const sub = await addTask(h, { title: "a.1", parentId: a.id });
    const out = await h.run<{ taskIds: string[] }>("ws.project.delete", {
      id: p.id,
      tasks: "move",
    });
    expect(out.taskIds.sort()).toEqual([a.id, sub.id].sort());
    await expect(h.run("ws.project.get", { id: p.id })).rejects.toMatchObject({
      code: "not_found",
    });
    const inbox = await h.run<TaskView[]>("ws.task.list", { projectId: "inbox" });
    expect(inbox.map((t) => t.title).sort()).toEqual(["a", "a.1"]);
    expect(inbox.find((t) => t.id === sub.id)?.parentId).toBe(a.id);
    // Одну задачу користувач уже переніс деінде — відновлення її не чіпає.
    const q = await h.run<Project>("ws.project.add", { name: "Q" });
    await h.run("ws.task.move", { id: sub.id, projectId: q.id });

    const back = await h.run<ProjectWithStats>("ws.project.restore", {
      id: p.id,
      tasks: "move",
      taskIds: out.taskIds,
    });
    expect(back.counts.total).toBe(1);
    expect((await h.run<TaskView>("ws.task.get", { id: a.id })).projectId).toBe(p.id);
    expect((await h.run<TaskView>("ws.task.get", { id: sub.id })).projectId).toBe(q.id);
    expect(await pendingCount(h.store)).toBeGreaterThan(0);
  });

  it("delete with delete removes tasks softly; restore undeletes them", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const a = await addTask(h, { title: "a", projectId: p.id });
    const keep = await addTask(h, { title: "inbox task" });
    const out = await h.run<{ taskIds: string[] }>("ws.project.delete", {
      id: p.id,
      tasks: "delete",
    });
    expect((await h.run<TaskView[]>("ws.task.list")).map((t) => t.id)).toEqual([keep.id]);
    const rows = await h.store.db.select().from(schema.wsTask).all();
    expect(rows.find((r) => r.id === a.id)?.isDeleted).toBe(true);

    await h.run("ws.project.restore", { id: p.id, tasks: "delete", taskIds: out.taskIds });
    expect((await h.run<ProjectWithStats>("ws.project.get", { id: p.id })).counts.open).toBe(1);
    expect((await h.run<TaskView>("ws.task.get", { id: a.id })).projectId).toBe(p.id);
  });

  it("restore refuses when the name was taken meanwhile", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    await h.run("ws.project.delete", { id: p.id, tasks: "move" });
    await h.run("ws.project.add", { name: "p" });
    await expect(
      h.run("ws.project.restore", { id: p.id, tasks: "move", taskIds: [] }),
    ).rejects.toMatchObject({ code: "duplicate" });
  });

  it("an agent call to delete becomes a proposal", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const r = await h.registry.invoke("ws.project.delete", { id: p.id, tasks: "delete" }, h.ctx, {
      caller: "agent",
    });
    expect(r.status).toBe("proposed");
    expect((await h.run<ProjectWithStats>("ws.project.get", { id: p.id })).id).toBe(p.id);
  });
});

describe("ws.task.reorder", () => {
  const manual = (rows: TaskView[]) =>
    [...rows]
      .sort(
        (a, b) =>
          a.sortKey.localeCompare(b.sortKey) ||
          a.createdAt - b.createdAt ||
          a.id.localeCompare(b.id),
      )
      .map((t) => t.title);

  it("rebalances unsorted siblings, then uses fractional keys between neighbours", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    // Різний час створення: без ключів порядок «Вручну» — за created_at.
    const at = (s: number) => h.setNow(`2026-12-13T10:00:0${s}Z`);
    at(1);
    const a = await addTask(h, { title: "a", projectId: p.id });
    at(2);
    const b = await addTask(h, { title: "b", projectId: p.id });
    at(3);
    const c = await addTask(h, { title: "c", projectId: p.id });
    await addTask(h, { title: "other project" });
    const first = await h.run<{ rebalanced: number }>("ws.task.reorder", {
      id: c.id,
      after: a.id,
    });
    expect(first.rebalanced).toBe(3); // усі ключі були порожні
    const list = () => h.run<TaskView[]>("ws.task.list", { projectId: p.id });
    expect(manual(await list())).toEqual(["a", "c", "b"]);
    const second = await h.run<{ rebalanced: number }>("ws.task.reorder", {
      id: a.id,
      before: b.id,
    });
    expect(second.rebalanced).toBe(0); // лише один рядок отримав ключ між c і b
    expect(manual(await list())).toEqual(["c", "a", "b"]);
    await h.run("ws.task.reorder", { id: c.id, after: b.id });
    expect(manual(await list())).toEqual(["a", "b", "c"]);
  });

  it("many inserts between the same neighbours stay ordered and short (rebalance)", async () => {
    const h = await harness();
    const top = await addTask(h, { title: "top" });
    const bottom = await addTask(h, { title: "bottom" });
    await h.run("ws.task.reorder", { id: bottom.id, after: top.id });
    const expected = ["top", "bottom"];
    let rebalances = 0;
    for (let i = 0; i < 150; i++) {
      const t = await addTask(h, { title: `n${i}` });
      // Щоразу — одразу під «top», тобто між тими самими сусідами, що звужуються.
      const r = await h.run<{ rebalanced: number; task: TaskView }>("ws.task.reorder", {
        id: t.id,
        after: top.id,
      });
      if (r.rebalanced > 0) rebalances++;
      expected.splice(1, 0, `n${i}`);
    }
    const rows = await h.run<TaskView[]>("ws.task.list", { projectId: "inbox" });
    expect(manual(rows)).toEqual(expected);
    expect(Math.max(...rows.map((r) => r.sortKey.length))).toBeLessThanOrEqual(24);
    expect(rebalances).toBeGreaterThan(0);
  });

  it("rejects a non-sibling neighbour and a missing anchor", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const a = await addTask(h, { title: "a", projectId: p.id });
    const x = await addTask(h, { title: "x" });
    await expect(h.run("ws.task.reorder", { id: a.id, after: x.id })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(h.run("ws.task.reorder", { id: a.id })).rejects.toThrow();
  });
});

describe("ws.task.complete withSubtasks", () => {
  it("completes open subtasks too when asked", async () => {
    const h = await harness();
    const parent = await addTask(h, { title: "parent" });
    const s1 = await addTask(h, { title: "s1", parentId: parent.id });
    const s2 = await addTask(h, { title: "s2", parentId: parent.id });
    await h.run("ws.task.complete", { id: parent.id });
    expect((await h.run<TaskView>("ws.task.get", { id: s1.id })).status).toBe("todo");
    await h.run("ws.task.reopen", { id: parent.id });
    await h.run("ws.task.complete", { id: parent.id, withSubtasks: true });
    for (const s of [s1, s2]) {
      expect((await h.run<TaskView>("ws.task.get", { id: s.id })).status).toBe("done");
    }
  });
});

describe("ws.task.add / get / update", () => {
  it("stores due fields in the context time zone", async () => {
    const h = await harness();
    const timed = await addTask(h, {
      title: "Рендер",
      dueDate: "2026-12-14",
      dueTime: "20:00",
      reminders: [60, 0, 30, 30],
      priority: 1,
    });
    expect(timed).toMatchObject({
      dueLocalDate: "2026-12-14",
      dueLocalTime: "20:00",
      timeZone: "Europe/Kyiv",
      dueAt: "2026-12-14T18:00:00.000Z",
      reminders: [0, 30, 60],
      priority: 1,
      projectId: null,
      status: "todo",
      source: "user",
    });
    const allDay = await addTask(h, { title: "Весь день", dueDate: "2026-12-14" });
    expect(allDay).toMatchObject({ dueLocalTime: null, dueAt: "2026-12-13T22:00:00.000Z" });
    const none = await addTask(h, { title: "Без дати" });
    expect(none).toMatchObject({ dueLocalDate: null, dueAt: null, timeZone: null });
    expect(await pendingCount(h.store)).toBe(3);
  });

  it("validates input", async () => {
    const h = await harness();
    await expect(addTask(h, { title: "x", dueTime: "10:00" })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(addTask(h, { title: "x", reminders: [-5] })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(addTask(h, { title: "x", repeat: "FREQ=YEARLY" })).rejects.toMatchObject({
      code: "unsupported_repeat",
    });
    await expect(addTask(h, { title: "x", projectId: "nope" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(addTask(h, { title: "x", dueDate: "2026-02-30" })).rejects.toThrow();
    await expect(addTask(h, { title: "x", dueTime: "25:00" })).rejects.toThrow();
  });

  it("gives a repeating task today as the start date; checklist and links are parsed", async () => {
    const h = await harness();
    const t = await addTask(h, {
      title: "Вода",
      repeat: "freq=daily",
      checklist: ["склянка", { text: "друга", done: true }],
      links: [{ kind: "note", ref: "Minecraft Rust/Ідеї.md", title: "Ідеї" }],
    });
    expect(t).toMatchObject({ dueLocalDate: "2026-12-13", repeatRule: "FREQ=DAILY" });
    expect(t.checklist.map((c) => [c.text, c.done])).toEqual([
      ["склянка", false],
      ["друга", true],
    ]);
    expect(t.checklist.every((c) => c.id.length > 10)).toBe(true);
    expect(t.links).toEqual([{ kind: "note", ref: "Minecraft Rust/Ідеї.md", title: "Ідеї" }]);
  });

  it("subtasks inherit the parent's project; get returns them", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const parent = await addTask(h, { title: "Parent", projectId: p.id });
    const child = await addTask(h, { title: "Child", parentId: parent.id });
    expect(child.projectId).toBe(p.id);
    await expect(addTask(h, { title: "x", parentId: parent.id, projectId: null })).rejects.toThrow(
      WorkspaceError,
    );
    const got = await h.run<TaskView & { subtasks: TaskView[] }>("ws.task.get", { id: parent.id });
    expect(got.subtasks.map((s) => s.title)).toEqual(["Child"]);
  });

  it("updates and clears fields", async () => {
    const h = await harness();
    const t = await addTask(h, { title: "x", dueDate: "2026-12-14", dueTime: "20:00" });
    const timeOnly = await h.run<TaskView>("ws.task.update", { id: t.id, dueTime: "21:15" });
    expect(timeOnly).toMatchObject({ dueLocalTime: "21:15", dueAt: "2026-12-14T19:15:00.000Z" });
    const allDay = await h.run<TaskView>("ws.task.update", { id: t.id, dueTime: null });
    expect(allDay).toMatchObject({ dueLocalTime: null, dueAt: "2026-12-13T22:00:00.000Z" });
    const cleared = await h.run<TaskView>("ws.task.update", {
      id: t.id,
      dueDate: null,
      note: "**md**",
      title: "y",
      priority: 2,
    });
    expect(cleared).toMatchObject({
      dueLocalDate: null,
      dueAt: null,
      timeZone: null,
      noteMd: "**md**",
      title: "y",
      priority: 2,
    });
    const rep = await h.run<TaskView>("ws.task.update", { id: t.id, repeat: "FREQ=WEEKLY" });
    expect(rep).toMatchObject({ repeatRule: "FREQ=WEEKLY", dueLocalDate: "2026-12-13" });
    await expect(h.run("ws.task.update", { id: t.id, dueDate: null })).rejects.toMatchObject({
      code: "invalid",
    });
    const unrepeated = await h.run<TaskView>("ws.task.update", {
      id: t.id,
      dueDate: null,
      repeat: null,
    });
    expect(unrepeated).toMatchObject({ repeatRule: null, dueLocalDate: null, dueAt: null });
    await expect(h.run("ws.task.update", { id: t.id })).rejects.toThrow(WorkspaceError);
    await expect(h.run("ws.task.update", { id: t.id, status: "done" })).rejects.toThrow();
  });

  it("keeps the task's own time zone when only the time changes", async () => {
    const h = await harness({ timeZone: "America/New_York" });
    const t = await addTask(h, { title: "x", dueDate: "2026-12-14", dueTime: "09:00" });
    expect(t.dueAt).toBe("2026-12-14T14:00:00.000Z");
    const kyiv = { ...h.ctx, timeZone: "Europe/Kyiv" };
    const r = await h.registry.invoke("ws.task.update", { id: t.id, dueTime: "10:00" }, kyiv, {
      caller: "user",
    });
    expect(r.status === "done" && (r.output as TaskView)).toMatchObject({
      timeZone: "America/New_York",
      dueAt: "2026-12-14T15:00:00.000Z",
    });
  });
});

describe("ws.task.list", () => {
  it("filters by project/inbox, status, due range and text; sorts", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const a = await addTask(h, {
      title: "Alpha",
      projectId: p.id,
      dueDate: "2026-12-15",
      priority: 3,
    });
    h.setNow("2026-12-13T10:01:00Z");
    const b = await addTask(h, {
      title: "Beta",
      projectId: p.id,
      dueDate: "2026-12-14",
      dueTime: "10:00",
      priority: 1,
    });
    h.setNow("2026-12-13T10:02:00Z");
    const c = await addTask(h, { title: "Gamma", note: "find ALPHA notes", priority: 2 });
    h.setNow("2026-12-13T10:03:00Z");
    const d = await addTask(h, { title: "Delta", dueDate: "2026-12-14" });
    await h.run("ws.task.complete", { id: d.id });

    const ids = (xs: TaskView[]) => xs.map((x) => x.id);
    expect(ids(await h.run("ws.task.list"))).toEqual([d.id, b.id, a.id, c.id]);
    expect(ids(await h.run("ws.task.list", { sort: "priority" }))).toEqual([
      b.id,
      c.id,
      a.id,
      d.id,
    ]);
    expect(ids(await h.run("ws.task.list", { sort: "created" }))).toEqual([d.id, c.id, b.id, a.id]);
    expect(ids(await h.run("ws.task.list", { projectId: p.id }))).toEqual([b.id, a.id]);
    expect(ids(await h.run("ws.task.list", { projectId: "inbox" }))).toEqual([d.id, c.id]);
    expect(ids(await h.run("ws.task.list", { status: "done" }))).toEqual([d.id]);
    expect(ids(await h.run("ws.task.list", { open: true }))).toEqual([b.id, a.id, c.id]);
    expect(ids(await h.run("ws.task.list", { status: ["todo", "done"], limit: 2 }))).toEqual([
      d.id,
      b.id,
    ]);
    expect(ids(await h.run("ws.task.list", { from: "2026-12-15", to: "2026-12-31" }))).toEqual([
      a.id,
    ]);
    expect(ids(await h.run("ws.task.list", { q: "alpha" }))).toEqual([a.id, c.id]);
    const [row] = await h.run<TaskView[]>("ws.task.list", { q: "beta" });
    expect(row).toMatchObject({ reminders: [], checklist: [], links: [] });
    expect(row && "remindersJson" in row).toBe(false);
  });
});

describe("ws.task.complete / reopen", () => {
  it("completes a plain task and reopens it", async () => {
    const h = await harness();
    const t = await addTask(h, { title: "x" });
    const r = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r.next).toBeNull();
    expect(r.task).toMatchObject({
      status: "done",
      completedAt: Date.parse("2026-12-13T10:00:00Z"),
    });
    const again = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(again.task.completedAt).toBe(r.task.completedAt);
    const re = await h.run<TaskView>("ws.task.reopen", { id: t.id });
    expect(re).toMatchObject({ status: "todo", completedAt: null });
    await h.run("ws.task.update", { id: t.id, status: "cancelled" });
    await expect(h.run("ws.task.complete", { id: t.id })).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("creates the next occurrence of a repeating task with a reset checklist", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const t = await addTask(h, {
      title: "Звіт",
      projectId: p.id,
      dueDate: "2026-12-14",
      dueTime: "09:30",
      repeat: "FREQ=WEEKLY;BYDAY=MO,TH",
      reminders: [30],
      checklist: [{ text: "a", done: true }, "b"],
      priority: 2,
    });
    const r = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r.task.status).toBe("done");
    expect(r.next).toMatchObject({
      title: "Звіт",
      projectId: p.id,
      status: "todo",
      priority: 2,
      dueLocalDate: "2026-12-17",
      dueLocalTime: "09:30",
      dueAt: "2026-12-17T07:30:00.000Z",
      timeZone: "Europe/Kyiv",
      reminders: [30],
      repeatRule: "FREQ=WEEKLY;BYDAY=MO,TH",
      completedAt: null,
    });
    expect(r.next?.id).not.toBe(t.id);
    expect(r.next?.checklist.map((c) => c.done)).toEqual([false, false]);
    expect(r.next?.checklist.map((c) => c.text)).toEqual(["a", "b"]);
  });

  it("monthly on Jan 31 → Feb 28 → Mar 31", async () => {
    const h = await harness({ now: "2027-01-31T10:00:00Z" });
    const t = await addTask(h, { title: "Оренда", dueDate: "2027-01-31", repeat: "FREQ=MONTHLY" });
    const r1 = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r1.next).toMatchObject({
      dueLocalDate: "2027-02-28",
      repeatRule: "FREQ=MONTHLY;BYMONTHDAY=31",
    });
    h.setNow("2027-02-28T10:00:00Z");
    const r2 = await h.run<CompleteResult>("ws.task.complete", { id: r1.next?.id });
    expect(r2.next?.dueLocalDate).toBe("2027-03-31");
  });

  it("keeps the wall time across DST", async () => {
    const h = await harness({ now: "2027-03-27T05:00:00Z" });
    const t = await addTask(h, {
      title: "Ранок",
      dueDate: "2027-03-27",
      dueTime: "09:00",
      repeat: "FREQ=DAILY",
    });
    expect(t.dueAt).toBe("2027-03-27T07:00:00.000Z");
    const r1 = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r1.next).toMatchObject({
      dueLocalDate: "2027-03-28",
      dueAt: "2027-03-28T06:00:00.000Z",
    });
  });

  it("creates exactly one next occurrence: reopen → complete, double tap", async () => {
    const h = await harness();
    const t = await addTask(h, { title: "x", dueDate: "2026-12-13", repeat: "FREQ=DAILY" });
    // Подвійний тап: два одночасні виклики.
    const [r1, r2] = await Promise.all([
      h.run<CompleteResult>("ws.task.complete", { id: t.id }),
      h.run<CompleteResult>("ws.task.complete", { id: t.id }),
    ]);
    expect(r1.next?.id).toBeDefined();
    expect(r2.next?.id).toBe(r1.next?.id);
    const r1b = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r1b.next).toBeNull();
    await h.run("ws.task.reopen", { id: t.id });
    h.setNow("2026-12-15T10:00:00Z");
    const r3 = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r3.next?.dueLocalDate).toBe("2026-12-14");
    const open = await h.run<TaskView[]>("ws.task.list", { open: true });
    expect(open.map((x) => x.dueLocalDate)).toEqual(["2026-12-14"]);
    const raw = await h.store.db.select().from(schema.wsTask).all();
    expect(raw).toHaveLength(2);
  });

  it("does not recreate a deleted next occurrence", async () => {
    const h = await harness();
    const t = await addTask(h, { title: "x", dueDate: "2026-12-13", repeat: "FREQ=DAILY" });
    const r1 = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    await h.run("ws.task.delete", { id: r1.next?.id });
    await h.run("ws.task.reopen", { id: t.id });
    const r2 = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r2.next).toBeNull();
    expect(r2.task.status).toBe("done");
    expect(await h.run<TaskView[]>("ws.task.list", { open: true })).toEqual([]);
  });

  it("two devices completing the same task produce the same next id", async () => {
    const a = await harness({ deviceKind: "pc" });
    const b = await harness({ deviceKind: "android" });
    const seed = {
      id: "0193b000-0000-7000-8000-000000000001",
      title: "x",
      dueLocalDate: "2026-12-13",
      timeZone: "Europe/Kyiv",
      repeatRule: "FREQ=DAILY",
    };
    const { createRepository } = await import("@study/db");
    await createRepository(a.store, schema.wsTask).insert(seed);
    await createRepository(b.store, schema.wsTask).insert(seed);
    const ra = await a.run<CompleteResult>("ws.task.complete", { id: seed.id });
    const rb = await b.run<CompleteResult>("ws.task.complete", { id: seed.id });
    expect(ra.next?.id).toBeDefined();
    expect(ra.next?.id).toBe(rb.next?.id);
  });

  it("an overdue repeating task jumps past today", async () => {
    const h = await harness();
    const t = await addTask(h, { title: "x", dueDate: "2026-12-10", repeat: "FREQ=DAILY" });
    const r = await h.run<CompleteResult>("ws.task.complete", { id: t.id });
    expect(r.next?.dueLocalDate).toBe("2026-12-14");
  });
});

describe("ws.task.delete / move", () => {
  it("soft-deletes a task with its subtasks", async () => {
    const h = await harness();
    const parent = await addTask(h, { title: "P" });
    const child = await addTask(h, { title: "C", parentId: parent.id });
    await addTask(h, { title: "GC", parentId: child.id });
    const r = await h.run<{ subtasks: number }>("ws.task.delete", { id: parent.id });
    expect(r.subtasks).toBe(2);
    expect(await h.run<TaskView[]>("ws.task.list")).toEqual([]);
    const raw = await h.store.db.select().from(schema.wsTask).all();
    expect(raw.every((x) => x.isDeleted)).toBe(true);
    await expect(h.run("ws.task.get", { id: parent.id })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("moves a task with subtasks between projects and the inbox", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "P" });
    const parent = await addTask(h, { title: "P" });
    const child = await addTask(h, { title: "C", parentId: parent.id });
    const moved = await h.run<TaskView>("ws.task.move", { id: parent.id, projectId: p.id });
    expect(moved.projectId).toBe(p.id);
    expect((await h.run<TaskView>("ws.task.get", { id: child.id })).projectId).toBe(p.id);
    const detached = await h.run<TaskView>("ws.task.move", { id: child.id, projectId: null });
    expect(detached).toMatchObject({ projectId: null, parentId: null });
    const reordered = await h.run<TaskView>("ws.task.move", { id: parent.id, sortKey: "b" });
    expect(reordered.sortKey).toBe("b");
    await expect(h.run("ws.task.move", { id: parent.id, projectId: "nope" })).rejects.toMatchObject(
      { code: "not_found" },
    );
  });
});

describe("ws.task.quick", () => {
  it("ws.task.parse previews, ws.task.quick creates", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "Minecraft Rust" });
    const text = "завтра о 20 зробити рендер #minecraft-rust !1 нагадай за 30 хв";
    const preview = await h.run<QuickResult>("ws.task.parse", { text });
    expect(preview.draft.projectId).toBe(p.id);
    expect(preview.tokens.map((t) => t.kind)).toEqual([
      "date",
      "time",
      "project",
      "priority",
      "reminder",
    ]);
    expect(await h.run<TaskView[]>("ws.task.list")).toEqual([]);

    const r = await h.run<{ parsed: QuickResult; task: TaskView }>("ws.task.quick", { text });
    expect(r.task).toMatchObject({
      title: "зробити рендер",
      projectId: p.id,
      priority: 1,
      dueLocalDate: "2026-12-14",
      dueLocalTime: "20:00",
      dueAt: "2026-12-14T18:00:00.000Z",
      reminders: [30],
      source: "quick",
    });
  });

  it("uses the fallback project, reports unknown tags and rejects an empty title", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "Default" });
    const r = await h.run<{ parsed: QuickResult; task: TaskView }>("ws.task.quick", {
      text: "кіно #нове",
      projectId: p.id,
    });
    expect(r.parsed.unknownProject).toBe("нове");
    expect(r.task.projectId).toBe(p.id);
    await expect(h.run("ws.task.quick", { text: "завтра о 20 !1" })).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

describe("ws.today", () => {
  it("groups overdue / today / no date / done and counts the week", async () => {
    const h = await harness({ now: "2026-12-16T10:00:00Z" }); // ср
    const over = await addTask(h, { title: "over", dueDate: "2026-12-14" });
    const t1 = await addTask(h, { title: "t1", dueDate: "2026-12-16", dueTime: "18:00" });
    const t0 = await addTask(h, { title: "t0", dueDate: "2026-12-16", priority: 1 });
    const nd = await addTask(h, { title: "nd" });
    const fin = await addTask(h, { title: "fin", dueDate: "2026-12-16" });
    await h.run("ws.task.complete", { id: fin.id });
    await addTask(h, { title: "next", dueDate: "2026-12-20" });
    const r = await h.run<TodayResult>("ws.today");
    expect(r.date).toBe("2026-12-16");
    expect(r.overdue.map((t) => t.id)).toEqual([over.id]);
    expect(r.today.map((t) => t.id)).toEqual([t0.id, t1.id]);
    expect(r.noDate.map((t) => t.id)).toEqual([nd.id]);
    expect(r.done.map((t) => t.id)).toEqual([fin.id]);
    expect(r.week.map((d) => d.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(r.week.map((d) => [d.total, d.done, d.open])).toEqual([
      [1, 0, 1],
      [0, 0, 0],
      [3, 1, 2],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [1, 0, 1],
    ]);
    const other = await h.run<TodayResult>("ws.today", { date: "2026-12-20", projectId: "inbox" });
    expect(other.today.map((t) => t.title)).toEqual(["next"]);
    expect(other.overdue.map((t) => t.title)).toEqual(["over", "t0", "t1"]);
  });
});

describe("ws.review.summary", () => {
  it("summarizes a week: done vs planned, focus, streak, change", async () => {
    const h = await harness({ now: "2026-12-07T08:00:00Z" });
    const mc = await h.run<Project>("ws.project.add", { name: "Minecraft Rust" });
    const rem = await h.run<Project>("ws.project.add", { name: "Ремонт" });
    // Попередній тиждень (7–13 груд): 2 заплановані, 1 виконана.
    const prevA = await addTask(h, { title: "pa", dueDate: "2026-12-08" });
    await addTask(h, { title: "pb", dueDate: "2026-12-09" });
    h.setNow("2026-12-08T10:00:00Z");
    await h.run("ws.task.complete", { id: prevA.id });

    // Цей тиждень (14–20 груд).
    const plan = async (title: string, date: string, projectId: string | null) =>
      addTask(h, { title, dueDate: date, projectId });
    const a = await plan("a", "2026-12-14", mc.id);
    const b = await plan("b", "2026-12-15", mc.id);
    const c = await plan("c", "2026-12-16", rem.id);
    await plan("d", "2026-12-17", null);
    const e = await plan("e", "2026-12-18", null);
    await h.run("ws.task.update", { id: e.id, status: "cancelled" });
    const nd = await addTask(h, { title: "nd" });

    h.setNow("2026-12-14T10:00:00Z");
    await h.run("ws.task.complete", { id: a.id });
    h.setNow("2026-12-15T10:00:00Z");
    await h.run("ws.task.complete", { id: b.id });
    await h.run("ws.task.complete", { id: nd.id });
    h.setNow("2026-12-16T21:30:00Z"); // 23:30 Київ — ще 16-те
    await h.run("ws.task.complete", { id: c.id });
    h.setNow("2026-12-17T12:00:00Z");

    const r = await h.run<ReviewSummary>("ws.review.summary", { period: "week" });
    expect(r).toMatchObject({
      period: "week",
      from: "2026-12-14",
      to: "2026-12-20",
      planned: 4,
      plannedDone: 3,
      done: 4,
      rate: 75,
      streak: 3,
      previous: { from: "2026-12-07", to: "2026-12-13", planned: 2, plannedDone: 1, done: 1 },
      change: { done: { delta: 3, pct: 300 }, planned: { delta: 2, pct: 100 } },
    });
    expect(r.days.map((d) => [d.date, d.planned, d.plannedDone, d.done])).toEqual([
      ["2026-12-14", 1, 1, 1],
      ["2026-12-15", 1, 1, 2],
      ["2026-12-16", 1, 1, 1],
      ["2026-12-17", 1, 0, 0],
      ["2026-12-18", 0, 0, 0],
      ["2026-12-19", 0, 0, 0],
      ["2026-12-20", 0, 0, 0],
    ]);
    expect(r.focus).toEqual([
      { projectId: mc.id, name: "Minecraft Rust", done: 2, minutes: 0 },
      { projectId: null, name: null, done: 1, minutes: 0 },
      { projectId: rem.id, name: "Ремонт", done: 1, minutes: 0 },
    ]);

    const day = await h.run<ReviewSummary>("ws.review.summary", {
      period: "day",
      date: "2026-12-15",
    });
    expect(day).toMatchObject({ from: "2026-12-15", to: "2026-12-15", done: 2, streak: 2 });
    expect(day.previous).toMatchObject({ from: "2026-12-14", done: 1 });

    const month = await h.run<ReviewSummary>("ws.review.summary", { period: "month" });
    expect(month).toMatchObject({ from: "2026-12-01", to: "2026-12-31", done: 5, planned: 6 });
    expect(month.previous).toMatchObject({ from: "2026-11-01", to: "2026-11-30", done: 0 });
    expect(month.change.done.pct).toBeNull();
  });
});

describe("ws.task.relink", () => {
  const note = (ref: string, title = "") => ({ kind: "note", ref, title });
  it("rewrites exact note links and folder prefixes, done tasks too, through the repository", async () => {
    const h = await harness();
    const a = await addTask(h, {
      title: "a",
      links: [
        note("A/Формат чанків.md", "Формат чанків"),
        { kind: "archive", ref: "x", title: "" },
      ],
    });
    const b = await addTask(h, { title: "b", links: [note("A/Sub/N.md", "Своя назва")] });
    const c = await addTask(h, { title: "c", links: [note("AB/N.md")] });
    await h.run("ws.task.complete", { id: a.id });
    const before = await pendingCount(h.store);

    const r1 = await h.run<{ updated: number }>("ws.task.relink", {
      from: "A/Формат чанків.md",
      to: "A/Формат чанку.md",
    });
    expect(r1.updated).toBe(1);
    const a1 = await h.run<TaskView>("ws.task.get", { id: a.id });
    expect(a1.status).toBe("done");
    expect(a1.links).toEqual([
      note("A/Формат чанку.md", "Формат чанку"),
      { kind: "archive", ref: "x", title: "" },
    ]);
    expect(await pendingCount(h.store)).toBeGreaterThan(before);

    // Тека: без prefix нічого, з prefix — лише вміст `A/`, не `AB/`.
    expect(
      (await h.run<{ updated: number }>("ws.task.relink", { from: "A", to: "Z" })).updated,
    ).toBe(0);
    const r2 = await h.run<{ ids: string[] }>("ws.task.relink", {
      from: "A",
      to: "Z/A",
      prefix: true,
    });
    expect(r2.ids.sort()).toEqual([a.id, b.id].sort());
    expect((await h.run<TaskView>("ws.task.get", { id: b.id })).links).toEqual([
      note("Z/A/Sub/N.md", "Своя назва"),
    ]);
    expect((await h.run<TaskView>("ws.task.get", { id: c.id })).links[0]?.ref).toBe("AB/N.md");
    // Тека видалена з переносом у корінь.
    await h.run("ws.task.relink", { from: "Z/A/Sub", to: "", prefix: true });
    expect((await h.run<TaskView>("ws.task.get", { id: b.id })).links[0]?.ref).toBe("N.md");
    await expect(h.run("ws.task.relink", { from: "x.md", to: "" })).rejects.toThrow(/empty/);
  });
});

describe("idempotent apply of agent proposals", () => {
  it("creates rows with ids derived from the proposal and returns them on repeat", async () => {
    const h = await harness();
    const asProposal = async <T>(id: string, input: unknown, proposalId = "p-1"): Promise<T> => {
      const r = await h.registry.invoke(id, input, h.ctx, {
        caller: "agent",
        confirmed: true,
        proposalId,
      });
      if (r.status !== "done") throw new Error("not done");
      return r.output as T;
    };
    const t1 = await asProposal<TaskView>("ws.task.add", { title: "Хліб" });
    const t2 = await asProposal<TaskView>("ws.task.add", { title: "Хліб" });
    expect(t2.id).toBe(t1.id);
    expect(t1.id).toBe(await proposalObjectId("p-1"));
    expect(t1.source).toBe("agent");
    expect(await h.run<TaskView[]>("ws.task.list")).toHaveLength(1);
    // Deleted meanwhile: the repeat returns the existing (deleted) row instead of re-creating.
    await h.run("ws.task.delete", { id: t1.id });
    expect((await asProposal<TaskView>("ws.task.add", { title: "Хліб" })).id).toBe(t1.id);
    expect(await h.run<TaskView[]>("ws.task.list")).toEqual([]);

    const p1 = await asProposal<Project>("ws.project.add", { name: "Ремонт" }, "p-2");
    const p2 = await asProposal<Project>("ws.project.add", { name: "Ремонт" }, "p-2");
    expect(p2.id).toBe(p1.id);

    const e1 = await asProposal<{ id: string }>(
      "ws.timer.add",
      { startedAt: "2026-12-13T08:00:00Z", minutes: 30 },
      "p-3",
    );
    const e2 = await asProposal<{ id: string }>(
      "ws.timer.add",
      { startedAt: "2026-12-13T08:00:00Z", minutes: 30 },
      "p-3",
    );
    expect(e2.id).toBe(e1.id);
    const s1 = await asProposal<{ entry: { id: string } }>("ws.timer.start", {}, "p-4");
    h.setNow("2026-12-13T10:05:00Z");
    const s2 = await asProposal<{ entry: { id: string } }>("ws.timer.start", {}, "p-4");
    expect(s2.entry.id).toBe(s1.entry.id);
    expect((await h.run<{ total: number }>("ws.timer.list")).total).toBe(2);
    // Without a proposal ids stay random.
    const a = await addTask(h, { title: "x" });
    const b = await addTask(h, { title: "x" });
    expect(a.id).not.toBe(b.id);
  });
});
