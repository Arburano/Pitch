import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type MirrorCtx,
  type MirrorExportResult,
  type MirrorFs,
  type MirrorImportResult,
  type MirrorStatusItem,
  type Project,
  readMirrorState,
  type TaskView,
  workspaceCommands,
  workspaceMirrorCommands,
} from "./index";

const ROOT = "/vault";

class MemFs implements MirrorFs {
  files = new Map<string, string>();
  dirs = new Set<string>([ROOT]);
  renameOverwrites = true;
  async readText(p: string) {
    const v = this.files.get(p);
    if (v === undefined) throw new Error(`ENOENT ${p}`);
    return v;
  }
  async writeText(p: string, c: string) {
    this.files.set(p, c);
  }
  async rename(a: string, b: string) {
    const v = await this.readText(a);
    if (!this.renameOverwrites && this.files.has(b)) throw new Error("EEXIST");
    this.files.delete(a);
    this.files.set(b, v);
  }
  async remove(p: string) {
    this.files.delete(p);
  }
  async mkdir(p: string) {
    this.dirs.add(p.replace(/\/+$/, ""));
  }
  async exists(p: string) {
    return this.files.has(p) || this.dirs.has(p);
  }
}

async function harness(opts: { ensureFolder?: boolean } = {}) {
  let now = Date.parse("2026-12-19T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const fs = new MemFs();
  const ctx: MirrorCtx = {
    store,
    now: () => new Date(now),
    timeZone: "Europe/Kyiv",
    notes: {
      fs,
      root: ROOT,
      ...(opts.ensureFolder === false
        ? {}
        : {
            ensureFolder: async (p: string) => {
              await fs.mkdir(`${ROOT}/${p}`);
              return p;
            },
          }),
    },
  };
  const registry = new Registry<MirrorCtx>([...workspaceCommands, ...workspaceMirrorCommands]);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const tick = (ms = 60_000) => {
    now += ms;
  };
  const file = (rel: string) => fs.files.get(`${ROOT}/${rel}`) ?? "";
  const edit = (rel: string, fn: (s: string) => string) =>
    fs.files.set(`${ROOT}/${rel}`, fn(file(rel)));
  return { store, fs, ctx, registry, run, tick, file, edit, now: () => now };
}

type H = Awaited<ReturnType<typeof harness>>;
const P = "Гра/Задачі.md";
const exportAll = (h: H, projectId?: string) =>
  h.run<{ results: MirrorExportResult[] }>("ws.mirror.export", projectId ? { projectId } : {});
const importFile = (h: H, path = P, modifiedAt?: string) =>
  h.run<MirrorImportResult>("ws.mirror.import", { path, ...(modifiedAt ? { modifiedAt } : {}) });
const getTask = (h: H, id: string) => h.run<TaskView>("ws.task.get", { id });

async function seed(h: H) {
  const project = await h.run<Project>("ws.project.add", { name: "Гра", notesFolder: "Гра" });
  const a = await h.run<TaskView>("ws.task.add", {
    projectId: project.id,
    title: "Шум Перліна",
    priority: 1,
    dueDate: "2026-12-21",
    dueTime: "20:00",
  });
  const b = await h.run<TaskView>("ws.task.add", {
    projectId: project.id,
    title: "Бенчмарк",
    repeat: "FREQ=WEEKLY;BYDAY=SU",
    dueDate: "2026-12-20",
  });
  const inbox = await h.run<TaskView>("ws.task.add", { title: "Купити молоко" });
  return { project, a, b, inbox };
}

describe("ws.mirror.export", () => {
  it("writes inbox and project files once; same data → no rewrite", async () => {
    const h = await harness();
    const { project, a, b, inbox } = await seed(h);
    const r1 = await exportAll(h);
    expect(r1.results.map((r) => [r.projectId, r.path, r.status, r.tasks])).toEqual([
      ["inbox", "Вхідні/Задачі.md", "written", 1],
      [project.id, P, "written", 2],
    ]);
    expect(h.file(P)).toContain(`- [ ] Шум Перліна ⏰ 20:00 🔺 📅 2026-12-21 ^ws-${a.id}`);
    expect(h.file(P)).toContain(`- [ ] Бенчмарк 🔁 every week on Sunday 📅 2026-12-20 ^ws-${b.id}`);
    expect(h.file("Вхідні/Задачі.md")).toContain(`- [ ] Купити молоко ^ws-${inbox.id}`);
    expect([...h.fs.files.keys()].some((k) => k.endsWith(".tmp"))).toBe(false);
    const state = await readMirrorState(h.ctx, project.id);
    expect(state?.path).toBe(P);
    expect(Object.keys(state?.tasks ?? {}).sort()).toEqual([a.id, b.id].sort());

    h.tick();
    const r2 = await exportAll(h);
    expect(r2.results.map((r) => r.status)).toEqual(["unchanged", "unchanged"]);

    await h.run("ws.task.update", { id: a.id, priority: 2 });
    const r3 = await exportAll(h, project.id);
    expect(r3.results).toMatchObject([{ status: "written" }]);
    expect(h.file(P)).toContain("Шум Перліна ⏰ 20:00 ⏫ 📅");
  });

  it("works when rename cannot overwrite (Android adapters)", async () => {
    const h = await harness();
    const { project, a } = await seed(h);
    await exportAll(h);
    h.fs.renameOverwrites = false;
    await h.run("ws.task.update", { id: a.id, title: "Нова назва" });
    await exportAll(h, project.id);
    expect(h.file(P)).toContain("Нова назва");
    expect([...h.fs.files.keys()].some((k) => k.endsWith(".tmp"))).toBe(false);
  });

  it("creates a folder for a project without one, or skips without ensureFolder", async () => {
    const h = await harness();
    const p = await h.run<Project>("ws.project.add", { name: "Ремонт" });
    const r = await exportAll(h, p.id);
    expect(r.results[0]).toMatchObject({ status: "written", path: "Ремонт/Задачі.md" });
    expect((await h.run<Project>("ws.project.get", { id: p.id })).notesFolder).toBe("Ремонт");

    const h2 = await harness({ ensureFolder: false });
    const p2 = await h2.run<Project>("ws.project.add", { name: "Ремонт" });
    expect((await exportAll(h2, p2.id)).results[0]).toMatchObject({
      status: "skipped",
      reason: "no_folder",
    });
  });

  it("imports unread edits before overwriting the file", async () => {
    const h = await harness();
    const { project, a, b } = await seed(h);
    await exportAll(h);
    h.edit(P, (s) => s.replace("- [ ] Шум Перліна", "- [x] Шум Перліна"));
    h.tick();
    await h.run("ws.task.update", { id: b.id, priority: 3 });
    const r = await exportAll(h, project.id);
    expect(r.results[0]?.imported?.updated).toEqual([
      { taskId: a.id, title: "Шум Перліна", fields: ["status"] },
    ]);
    expect((await getTask(h, a.id)).status).toBe("done");
    expect(h.file(P)).toMatch(/- \[x\] Шум Перліна .*✅ 2026-12-19/);
    expect(h.file(P)).toContain("Бенчмарк 🔼");
  });
});

describe("ws.mirror.import", () => {
  it("applies file edits as user actions: complete (with repeat), rename, priority, dates", async () => {
    const h = await harness();
    const { a, b } = await seed(h);
    await exportAll(h);
    h.tick();
    h.edit(P, (s) =>
      s
        .replace(
          "- [ ] Шум Перліна ⏰ 20:00 🔺 📅 2026-12-21",
          "- [/] Шум Перліна v2 ⏰ 21:30 🔼 📅 2026-12-22",
        )
        .replace("- [ ] Бенчмарк", "- [x] Бенчмарк"),
    );
    const r = await importFile(h);
    expect(r.status).toBe("imported");
    expect(r.conflicts).toEqual([]);
    expect(Object.fromEntries(r.updated.map((u) => [u.taskId, u.fields.sort()]))).toEqual({
      [a.id]: ["dueDate", "dueTime", "priority", "status", "title"],
      [b.id]: ["status"],
    });
    expect(await getTask(h, a.id)).toMatchObject({
      title: "Шум Перліна v2",
      status: "doing",
      priority: 3,
      dueLocalDate: "2026-12-22",
      dueLocalTime: "21:30",
    });
    expect((await getTask(h, b.id)).status).toBe("done");
    // Повтор: наступний екземпляр з'явився і потрапив у файл.
    const open = await h.run<TaskView[]>("ws.task.list", { open: true, q: "Бенчмарк" });
    expect(open).toHaveLength(1);
    expect(open[0]?.dueLocalDate).toBe("2026-12-27");
    expect(h.file(P)).toContain(`📅 2026-12-27 ^ws-${open[0]?.id}`);
    expect(r.rewritten).toBe(true);

    // Повторний імпорт того самого файлу нічого не змінює.
    const again = await importFile(h);
    expect(again.updated).toEqual([]);
    expect(again.created).toEqual([]);
  });

  it("reopens, cancels and clears fields from the file", async () => {
    const h = await harness();
    const { a, b } = await seed(h);
    await h.run("ws.task.complete", { id: a.id });
    await exportAll(h);
    h.tick();
    h.edit(P, (s) =>
      s
        .replace(/- \[x\] Шум Перліна ⏰ 20:00 🔺 📅 2026-12-21 ✅ \S+/, "- [ ] Шум Перліна")
        .replace("- [ ] Бенчмарк 🔁 every week on Sunday", "- [-] Бенчмарк"),
    );
    const r = await importFile(h);
    expect(r.warnings).toEqual([]);
    expect(await getTask(h, a.id)).toMatchObject({
      status: "todo",
      priority: 4,
      dueLocalDate: null,
      dueLocalTime: null,
    });
    expect(await getTask(h, b.id)).toMatchObject({ status: "cancelled", repeatRule: null });
  });

  it("same field changed on both sides: the newer side wins and the loss is reported", async () => {
    const h = await harness();
    const { a } = await seed(h);
    await exportAll(h);
    h.tick();
    await h.run("ws.task.update", { id: a.id, title: "З застосунку", priority: 2 });
    const appTime = h.now();
    h.edit(P, (s) => s.replace("Шум Перліна ⏰", "З файлу ⏰"));

    // Файл старший за зміну в застосунку → лишається назва з застосунку.
    const older = await importFile(h, P, new Date(appTime - 30_000).toISOString());
    expect(older.conflicts).toEqual([
      {
        taskId: a.id,
        title: "З застосунку",
        field: "title",
        kept: "app",
        fileValue: "З файлу",
        appValue: "З застосунку",
      },
    ]);
    expect(await getTask(h, a.id)).toMatchObject({ title: "З застосунку", priority: 2 });
    expect(h.file(P)).toContain("- [ ] З застосунку ⏰ 20:00 ⏫");

    // Тепер файл новіший.
    h.tick();
    h.edit(P, (s) => s.replace("З застосунку ⏰", "Знову файл ⏰"));
    await h.run("ws.task.update", { id: a.id, title: "Застосунок 2" });
    h.tick();
    const newer = await importFile(h);
    expect(newer.conflicts[0]).toMatchObject({ field: "title", kept: "file" });
    expect((await getTask(h, a.id)).title).toBe("Знову файл");
  });

  it("new lines under «Відкриті» become tasks (subtasks too) and get ids", async () => {
    const h = await harness();
    const { project, a } = await seed(h);
    await exportAll(h);
    h.edit(P, (s) =>
      s.replace(
        `^ws-${a.id}\n`,
        `^ws-${a.id}\n  - [ ] Октави 🔼\n- [ ] Нова 📅 2026-12-30 🔁 every day\n- [ ]   \n`,
      ),
    );
    const r = await importFile(h);
    expect(r.created).toHaveLength(2);
    expect(r.warnings).toEqual([expect.stringContaining("without a title")]);
    const octaves = await getTask(h, r.created[0] as string);
    expect(octaves).toMatchObject({
      title: "Октави",
      parentId: a.id,
      projectId: project.id,
      priority: 3,
      source: "user",
    });
    expect(await getTask(h, r.created[1] as string)).toMatchObject({
      title: "Нова",
      dueLocalDate: "2026-12-30",
      repeatRule: "FREQ=DAILY",
    });
    const content = h.file(P);
    expect(content).toContain(`  - [ ] Октави 🔼 ^ws-${octaves.id}`);
    expect(content).not.toMatch(/- \[ \] Нова 📅 2026-12-30 🔁 every day\n/);
    expect(content).toContain(`- [ ] Нова 🔁 every day 📅 2026-12-30 ^ws-`);
    // Порожній рядок-задача лишився як текст користувача.
    expect(content).toContain("- [ ]");

    const again = await importFile(h);
    expect(again.created).toEqual([]);
    expect(await h.run<TaskView[]>("ws.task.list", { q: "Октави" })).toHaveLength(1);
  });

  it("is idempotent after a crash between creating tasks and rewriting the file", async () => {
    const h = await harness();
    await seed(h);
    await exportAll(h);
    h.edit(P, (s) => s.replace("## Відкриті\n\n", "## Відкриті\n\n- [ ] Раз\n"));
    const before = h.file(P);
    await importFile(h);
    h.fs.files.set(`${ROOT}/${P}`, before); // файл не встиг переписатись
    const r = await importFile(h);
    expect(r.created).toHaveLength(1);
    expect(await h.run<TaskView[]>("ws.task.list", { q: "Раз" })).toHaveLength(1);
  });

  it("a missing line never deletes a task; the next export brings it back", async () => {
    const h = await harness();
    const { a } = await seed(h);
    await exportAll(h);
    h.edit(P, (s) => s.replace(/- \[ \] Шум Перліна.*\n/, ""));
    const r = await importFile(h);
    expect(r.updated).toEqual([]);
    expect((await getTask(h, a.id)).isDeleted).toBe(false);
    expect(h.file(P)).toContain(`^ws-${a.id}`);
  });

  it("keeps user text, drops lines of unknown or deleted tasks", async () => {
    const h = await harness();
    const { a, b } = await seed(h);
    await exportAll(h);
    await h.run("ws.task.delete", { id: b.id });
    h.edit(P, (s) => `${s}\n## Ідеї\n\nвільний текст\n`);
    const r = await importFile(h);
    expect(r.warnings).toEqual([expect.stringContaining(`task ${b.id} not found`)]);
    expect(h.file(P)).not.toContain(b.id);
    expect(h.file(P)).toContain(a.id);
    expect(h.file(P).endsWith("## Ідеї\n\nвільний текст\n")).toBe(true);
  });

  it("skips files that are not this project's mirror", async () => {
    const h = await harness();
    await seed(h);
    await exportAll(h);
    h.fs.files.set(`${ROOT}/Інше/Нотатка.md`, "# Нотатка\n- [ ] x\n");
    expect(await importFile(h, "Інше/Нотатка.md")).toMatchObject({
      status: "skipped",
      reason: "not_mirror",
    });
    h.fs.files.set(`${ROOT}/Інше/Копія.md`, h.file(P));
    expect(await importFile(h, "Інше/Копія.md")).toMatchObject({ reason: "other_path" });
    h.fs.files.set(
      `${ROOT}/X/Задачі.md`,
      "---\nlifeos: tasks\nschemaVersion: 1\nproject: nope\n---\n",
    );
    expect(await importFile(h, "X/Задачі.md")).toMatchObject({ reason: "unknown_project" });
    h.edit(P, (s) => s.replace("schemaVersion: 1", "schemaVersion: 2"));
    expect(await importFile(h)).toMatchObject({ reason: "newer_schema" });
    await expect(importFile(h, "../etc/passwd")).rejects.toThrow();
  });

  it("without saved state (other device, rebuild) resolves differences by time", async () => {
    const h = await harness();
    const { a } = await seed(h);
    await exportAll(h);
    await h.ctx.store.db.run("delete from local_meta where key like 'ws.mirror:%'" as never);
    h.edit(P, (s) => s.replace("Шум Перліна ⏰", "Файл новіший ⏰"));
    h.tick();
    const r = await importFile(h);
    expect(r.conflicts).toMatchObject([{ field: "title", kept: "file" }]);
    expect((await getTask(h, a.id)).title).toBe("Файл новіший");
  });
});

describe("ws.mirror.rebuild / status", () => {
  it("status shows pending work; rebuild rewrites from the database", async () => {
    const h = await harness();
    const { project, a } = await seed(h);
    let s = await h.run<{ items: MirrorStatusItem[] }>("ws.mirror.status");
    expect(s.items.map((i) => [i.projectId, i.exists, i.pendingTasks])).toEqual([
      ["inbox", false, 1],
      [project.id, false, 2],
    ]);
    await exportAll(h);
    s = await h.run("ws.mirror.status", { projectId: project.id });
    expect(s.items[0]).toMatchObject({ exists: true, fileChanged: false, pendingTasks: 0 });

    h.edit(P, (x) => x.replace("Шум Перліна ⏰", "Правка ⏰").concat("\nмій рядок\n"));
    await h.run("ws.task.update", { id: a.id, priority: 3 });
    s = await h.run("ws.mirror.status", { projectId: project.id });
    expect(s.items[0]).toMatchObject({ fileChanged: true, pendingTasks: 1 });

    const r = await h.run<{ results: MirrorExportResult[] }>("ws.mirror.rebuild");
    expect(r.results.map((x) => x.status)).toEqual(["unchanged", "written"]);
    expect(h.file(P)).toContain("- [ ] Шум Перліна ⏰ 20:00 🔼");
    expect(h.file(P)).toContain("мій рядок");
    expect((await getTask(h, a.id)).title).toBe("Шум Перліна");
  });

  it("mirror commands are user-only proposals for the agent", async () => {
    const h = await harness();
    const r = await h.registry.invoke("ws.mirror.rebuild", {}, h.ctx, { caller: "agent" });
    expect(r.status).toBe("proposed");
    expect(workspaceMirrorCommands.map((c) => [c.id, c.mutates])).toEqual([
      ["ws.mirror.export", true],
      ["ws.mirror.import", true],
      ["ws.mirror.rebuild", true],
      ["ws.mirror.status", false],
    ]);
  });

  it("stores ⏳ plan_date both ways; a new plan date from the file clears plan_time", async () => {
    const h = await harness();
    const { a } = await seed(h);
    await h.run("ws.task.update", { id: a.id, planDate: "2026-12-20", planTime: "18:00" });
    await exportAll(h);
    expect(h.file(P)).toContain("⏳ 2026-12-20");
    expect(h.file(P)).not.toContain("18:00");
    h.tick();
    h.edit(P, (x) => x.replace("⏳ 2026-12-20", "⏳ 2026-12-22"));
    const r = await importFile(h);
    expect(r.warnings).toEqual([]);
    expect(r.updated).toEqual([{ taskId: a.id, title: "Шум Перліна", fields: ["planDate"] }]);
    const t = await getTask(h, a.id);
    expect([t.planDate, t.planTime, t.dueLocalDate]).toEqual(["2026-12-22", null, "2026-12-21"]);

    h.tick();
    h.edit(P, (x) =>
      x
        .replace(" ⏳ 2026-12-22", "")
        .replace("## Відкриті\n\n", "## Відкриті\n\n- [ ] Новий ⏳ 2026-12-23\n"),
    );
    await importFile(h);
    expect((await getTask(h, a.id)).planDate).toBeNull();
    const created = await h.run<TaskView[]>("ws.task.list", { q: "Новий" });
    expect(created.map((x) => x.planDate)).toEqual(["2026-12-23"]);
  });
});
