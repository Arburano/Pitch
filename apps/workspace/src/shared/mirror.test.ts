import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import { type NotesCtx, notesCommands } from "@study/notes-module";
import { MemoryFs } from "@study/vault";
import {
  type MirrorCtx,
  type Project,
  type TaskView,
  WorkspaceError,
  workspaceCommands,
  workspaceMirrorCommands,
} from "@study/workspace-module";
import initSqlJs from "sql.js";
import { describe, expect, it } from "vitest";
import { createPersistedSql } from "../platform/sqlPersist";
import { projectNameOf, restoreFromFiles, withProjectKey } from "./mirrorRestore";
import { type MirrorEvent, MirrorSync, mirrorKeysFor } from "./mirrorSync";

const ROOT = "/vault";
const INBOX_FILE = "Вхідні/Задачі.md";

async function harness(fs = new MemoryFs()) {
  let now = Date.parse("2026-12-19T10:00:00Z");
  const SQL = await initSqlJs();
  const sql = createPersistedSql(
    new SQL.Database(),
    { load: async () => null, save: async () => {} },
    { delayMs: 60_000 },
  );
  const store = await openStore(sql.executor, { deviceKind: "pc", now: () => now });
  const ctx = { store, now: () => new Date(now), timeZone: "Europe/Kyiv" };
  const notesCtx: NotesCtx = { fs, root: ROOT, now: () => new Date(now) };
  const ws = new Registry(workspaceCommands);
  const mirrorReg = new Registry(workspaceMirrorCommands);
  const notesReg = new Registry(notesCommands);
  const call = async <T>(r: Registry<never>, id: string, input: unknown, c: unknown) => {
    const out = await (r as Registry<unknown>).invoke(id, input, c, { caller: "user" });
    if (out.status !== "done") throw new Error(`${id} not done`);
    return out.output as T;
  };
  const notes = <T>(id: string, input: unknown = {}) =>
    call<T>(notesReg as never, id, input, notesCtx);
  const run = <T>(id: string, input: unknown = {}) => call<T>(ws as never, id, input, ctx);
  const mirrorCtx: MirrorCtx = {
    ...ctx,
    notes: {
      fs,
      root: ROOT,
      ensureFolder: async (name) =>
        (await notes<{ path: string }>("notes.folder.ensure", { path: name })).path,
    },
  };
  const runMirror = <T>(id: string, input: unknown = {}) =>
    call<T>(mirrorReg as never, id, input, mirrorCtx);
  const readFile = async (rel: string) =>
    (await fs.exists(`${ROOT}/${rel}`)) ? fs.readText(`${ROOT}/${rel}`) : null;
  const taskExists = async (id: string) => {
    try {
      await run("ws.task.get", { id });
      return true;
    } catch (e) {
      if (e instanceof WorkspaceError && e.code === "not_found") return false;
      throw e;
    }
  };
  const events: MirrorEvent[] = [];
  const refreshed: string[][] = [];
  let changed = 0;
  let enabled = true;
  const timers: (() => void)[] = [];
  const sync = new MirrorSync({
    run: runMirror,
    readFile,
    modifiedAt: async () => now,
    taskExists,
    refreshNotes: async (paths) => {
      refreshed.push(paths);
      await notes("notes.refresh", { paths });
    },
    changed: () => {
      changed++;
    },
    enabled: () => enabled,
    onEvent: (e) => events.push(e),
    setTimer: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimer: (t) => {
      timers[(t as number) - 1] = () => {};
    },
  });
  const listFiles = async () => {
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const e of await fs.list(dir ? `${ROOT}/${dir}` : ROOT)) {
        if (e.name.startsWith(".")) continue;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDir) await walk(rel);
        else out.push(rel);
      }
    };
    await walk("");
    return out;
  };
  const restore = () =>
    restoreFromFiles({
      run: (id, input) => (id.startsWith("ws.mirror.") ? runMirror(id, input) : run(id, input)),
      listFiles,
      readFile,
      writeFile: (rel, c) => fs.writeText(`${ROOT}/${rel}`, c),
      taskExists,
    });
  return {
    fs,
    run,
    notes,
    sync,
    events,
    refreshed,
    readFile,
    restore,
    timers,
    get changed() {
      return changed;
    },
    setEnabled: (v: boolean) => {
      enabled = v;
    },
    tick: (minutes = 1) => {
      now += minutes * 60_000;
    },
    write: (rel: string, c: string) => fs.writeText(`${ROOT}/${rel}`, c),
  };
}

const fire = (timers: (() => void)[]) => {
  const all = timers.splice(0);
  for (const f of all) f();
};

describe("MirrorSync", () => {
  it("debounces exports after mutations and refreshes the note index", async () => {
    const h = await harness();
    await h.run<TaskView>("ws.task.add", { title: "Купити плитку" });
    h.sync.schedule(["inbox"]);
    h.sync.schedule(["inbox"]);
    expect(await h.readFile(INBOX_FILE)).toBeNull();
    fire(h.timers);
    await h.sync.flush();
    const text = await h.readFile(INBOX_FILE);
    expect(text).toContain("- [ ] Купити плитку");
    expect(h.refreshed).toEqual([[INBOX_FILE]]);
    // Дзеркало видно в списку нотаток, але не в пошуку.
    const hits = await h.notes<{ hits: unknown[] }>("notes.search", { query: "плитку" });
    expect(hits.hits).toEqual([]);
    // Нічого не змінилось — файл не переписується.
    h.sync.schedule();
    const s = await h.sync.flush();
    expect(s?.written).toBe(0);
  });

  it("does nothing while switched off", async () => {
    const h = await harness();
    h.setEnabled(false);
    await h.run("ws.task.add", { title: "A" });
    h.sync.schedule();
    expect(h.timers).toHaveLength(0);
    expect(await h.sync.syncFromFiles()).toBeNull();
    expect(await h.readFile(INBOX_FILE)).toBeNull();
    // «Експортувати зараз» працює й вимкненим.
    expect((await h.sync.exportNow())?.written).toBeGreaterThan(0);
  });

  it("imports file edits on sync and reports the change", async () => {
    const h = await harness();
    const task = await h.run<TaskView>("ws.task.add", { title: "Подзвонити" });
    await h.sync.syncFromFiles();
    const text = (await h.readFile(INBOX_FILE)) ?? "";
    h.tick(5);
    await h.write(INBOX_FILE, text.replace("- [ ] Подзвонити", "- [x] Подзвонити"));
    await h.sync.syncFromFiles();
    expect((await h.run<TaskView>("ws.task.get", { id: task.id })).status).toBe("done");
    expect(h.events).toContainEqual({ kind: "imported", updated: 1, created: 0, conflicts: [] });
    expect(h.changed).toBe(1);
  });

  it("reports a conflict when the app and the file changed the same field", async () => {
    const h = await harness();
    const task = await h.run<TaskView>("ws.task.add", { title: "Звіт" });
    await h.sync.syncFromFiles();
    const text = (await h.readFile(INBOX_FILE)) ?? "";
    h.tick(1);
    await h.run("ws.task.update", { id: task.id, title: "Звіт (застосунок)" });
    h.tick(1);
    await h.write(INBOX_FILE, text.replace("- [ ] Звіт", "- [ ] Звіт (файл)"));
    await h.sync.syncFromFiles();
    const ev = h.events.find((e) => e.kind === "imported");
    expect(ev?.kind === "imported" && ev.conflicts).toMatchObject([
      { field: "title", kept: "file", taskId: task.id },
    ]);
    expect((await h.run<TaskView>("ws.task.get", { id: task.id })).title).toBe("Звіт (файл)");
  });

  it("never rewrites a backup whose tasks the database does not know; restore brings them back", async () => {
    // Пристрій A пише файли.
    const a = await harness();
    const p = await a.run<Project>("ws.project.add", { name: "Ремонт", notesFolder: "Ремонт" });
    const parent = await a.run<TaskView>("ws.task.add", {
      title: "Кухня",
      projectId: p.id,
      priority: 1,
      dueDate: "2026-12-24",
    });
    await a.run("ws.task.add", { title: "Плитка", projectId: p.id, parentId: parent.id });
    await a.run("ws.task.add", { title: "Вхідна", dueDate: "2026-12-21", dueTime: "09:30" });
    const done = await a.run<TaskView>("ws.task.add", { title: "Готова" });
    await a.run("ws.task.complete", { id: done.id });
    await a.sync.syncFromFiles();
    const backupInbox = (await a.readFile(INBOX_FILE)) ?? "";
    const backupProject = (await a.readFile("Ремонт/Задачі.md")) ?? "";
    expect(backupProject).toContain("Плитка");

    // Застосунок перевстановлено: порожня база, ті самі файли.
    const fs = new MemoryFs();
    await fs.seed(`${ROOT}/${INBOX_FILE}`, backupInbox);
    await fs.seed(`${ROOT}/Ремонт/Задачі.md`, `${backupProject}\nМої нотатки про ремонт.\n`);
    const b = await harness(fs);
    await b.sync.syncFromFiles();
    expect(await b.readFile(INBOX_FILE)).toBe(backupInbox);
    expect(b.events).toContainEqual({ kind: "blocked", paths: [INBOX_FILE] });
    expect(b.sync.blocked).toEqual([INBOX_FILE]);

    // Новий рядок, дописаний у файл, теж повертається.
    await b.write(
      "Ремонт/Задачі.md",
      (await b.readFile("Ремонт/Задачі.md"))?.replace(
        "## Відкриті\n",
        "## Відкриті\n\n- [ ] Фарба\n",
      ) ?? "",
    );
    const report = await b.restore();
    expect(report.projectsCreated).toEqual(["Ремонт"]);
    expect(report.tasksRestored).toBe(4);
    expect(report.tasksCreated).toBe(1);
    const tasks = await b.run<TaskView[]>("ws.task.list", {
      status: ["todo", "doing", "done", "cancelled"],
    });
    const byTitle = new Map(tasks.map((t) => [t.title, t]));
    expect(byTitle.get("Кухня")).toMatchObject({ priority: 1, dueLocalDate: "2026-12-24" });
    expect(byTitle.get("Плитка")?.parentId).toBe(byTitle.get("Кухня")?.id);
    expect(byTitle.get("Вхідна")).toMatchObject({
      dueLocalDate: "2026-12-21",
      dueLocalTime: "09:30",
    });
    expect(byTitle.get("Фарба")).toBeDefined();

    // Після відновлення — звичайне дзеркало: нові id, текст користувача на місці, без блокування.
    await b.sync.syncFromFiles();
    expect(b.sync.blocked).toEqual([]);
    const after = (await b.readFile("Ремонт/Задачі.md")) ?? "";
    expect(after).toContain(`^ws-${byTitle.get("Плитка")?.id}`);
    expect(after).toContain("Мої нотатки про ремонт.");
    expect(after).not.toContain(`^ws-${parent.id}`);
    // Повторне відновлення нічого не дублює.
    const again = await b.restore();
    expect(again.tasksRestored + again.tasksCreated).toBe(0);
  });
});

describe("mirror helpers", () => {
  it("finds which files a command touches", () => {
    expect(mirrorKeysFor("ws.task.update", { id: "t1" }, { id: "t1" })).toEqual({
      taskIds: ["t1"],
      projectIds: [],
      all: false,
    });
    expect(mirrorKeysFor("ws.task.move", { id: "t1" }, {})?.all).toBe(true);
    expect(mirrorKeysFor("ws.project.update", { id: "p1" }, {})).toEqual({
      taskIds: [],
      projectIds: ["p1"],
      all: false,
    });
    expect(mirrorKeysFor("ws.day.move", {}, {})?.all).toBe(true);
    expect(mirrorKeysFor("ws.mirror.export", {}, {})).toBeNull();
    for (const c of workspaceCommands.filter((x) => /^ws\.(usage|focus)\./.test(x.id))) {
      expect(mirrorKeysFor(c.id, { pkg: "a", id: "x" }, { saved: 1 })).toBeNull();
    }
    expect(workspaceCommands.some((c) => c.id === "ws.usage.import" && c.mutates)).toBe(true);
    expect(mirrorKeysFor("notes.update", {}, {})).toBeNull();
  });

  it("reads project names and replaces the project key in front matter only", () => {
    expect(projectNameOf("---\nlifeos: tasks\n---\n# Ремонт — задачі\n", "Ремонт/Задачі.md")).toBe(
      "Ремонт",
    );
    expect(projectNameOf("no heading", "A/B/Задачі.md")).toBe("B");
    const text = "---\nlifeos: tasks\nproject: old\n---\nproject: body\n";
    expect(withProjectKey(text, "new")).toBe(
      "---\nlifeos: tasks\nproject: new\n---\nproject: body\n",
    );
  });
});
