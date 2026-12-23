import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Registry } from "@study/commands";
import { MemoryFs, type VaultFs } from "@study/vault";
import { nodeFs } from "@study/vault/node";
import { afterEach, describe, expect, it } from "vitest";
import {
  type FolderNode,
  type NoteDetail,
  type NoteSummary,
  type NotesCtx,
  NotesError,
  notesCommands,
  notesStore,
  type SearchResult,
  type TrashEntry,
} from "./index";

const ROOT = "/vault";

function harness(fs: VaultFs = new MemoryFs(), root = ROOT) {
  let now = Date.parse("2026-12-14T10:00:00Z");
  const ctx: NotesCtx = { fs, root, now: () => new Date(now) };
  const registry = new Registry(notesCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  const read = (rel: string) => fs.readText(`${root}/${rel}`);
  return {
    fs,
    ctx,
    registry,
    run,
    read,
    tick: (minutes = 1) => {
      now += minutes * 60_000;
    },
  };
}

async function seeded(files: Record<string, string>) {
  const fs = new MemoryFs();
  for (const [p, c] of Object.entries(files)) await fs.seed(`${ROOT}/${p}`, c);
  return harness(fs);
}

describe("notes.create / get / update", () => {
  it("creates a note with front matter and reads it back", async () => {
    const h = harness();
    const n = await h.run<NoteSummary>("notes.create", {
      folder: "Minecraft Rust",
      title: "Формат чанків",
      body: "# Формат\nДив. [[Ідеї]] #rust\n",
      tags: ["#Game", "game", "dev"],
    });
    expect(n).toMatchObject({
      path: "Minecraft Rust/Формат чанків.md",
      title: "Формат чанків",
      folder: "Minecraft Rust",
      tags: ["dev", "game", "rust"],
      created: "2026-12-14T10:00:00.000Z",
      updated: "2026-12-14T10:00:00.000Z",
      pinned: false,
      preview: "Формат",
    });
    expect(await h.read(n.path)).toBe(
      "---\ncreated: 2026-12-14T10:00:00.000Z\nupdated: 2026-12-14T10:00:00.000Z\ntags:\n  - game\n  - dev\n---\n# Формат\nДив. [[Ідеї]] #rust\n",
    );
    const d = await h.run<NoteDetail>("notes.get", { path: "Minecraft Rust/Формат чанків" });
    expect(d.links).toEqual([
      {
        target: "Ідеї",
        heading: null,
        alias: null,
        embed: false,
        resolved: null,
        ambiguous: false,
        candidates: [],
      },
    ]);
    expect(d.headings).toEqual([{ level: 1, text: "Формат", line: 0 }]);
    expect(d.frontMatter.tags).toEqual(["game", "dev"]);
  });

  it("appends ' 2', ' 3' on name collisions (case-insensitive)", async () => {
    const h = harness();
    const a = await h.run<NoteSummary>("notes.create", { title: "Idea" });
    const b = await h.run<NoteSummary>("notes.create", { title: "idea" });
    const c = await h.run<NoteSummary>("notes.create", { title: "Idea:" });
    expect([a.path, b.path, c.path]).toEqual(["Idea.md", "idea 2.md", "Idea 3.md"]);
  });

  it("updates body/tags, sets updated and keeps unknown front matter", async () => {
    const h = await seeded({
      "Note.md":
        "---\naliases: [N]\ncreated: 2026-01-01\nupdated: 2026-01-02\ncustom: keep me\n---\nold",
    });
    const u = await h.run<NoteSummary>("notes.update", {
      path: "Note.md",
      body: "new #tag",
      tags: ["x"],
      baseUpdated: "2026-01-02",
    });
    expect(u).toMatchObject({ updated: "2026-12-14T10:00:00.000Z", tags: ["tag", "x"] });
    expect(await h.read("Note.md")).toBe(
      "---\naliases: [N]\ncreated: 2026-01-01\nupdated: 2026-12-14T10:00:00.000Z\ncustom: keep me\ntags:\n  - x\n---\nnew #tag",
    );
    await expect(
      h.run("notes.update", { path: "Note.md", body: "x", baseUpdated: "2026-01-02" }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("adds front matter to plain Obsidian files on update", async () => {
    const h = await seeded({ "Plain.md": "just text" });
    await h.run("notes.update", { path: "Plain.md", tags: ["a"] });
    expect(await h.read("Plain.md")).toBe(
      "---\ntags:\n  - a\nupdated: 2026-12-14T10:00:00.000Z\n---\njust text",
    );
  });

  it("writes atomically: no temp files remain", async () => {
    const h = harness();
    await h.run("notes.create", { folder: "A", title: "One", body: "x" });
    await h.run("notes.update", { path: "A/One.md", body: "y" });
    expect((await h.fs.list(`${ROOT}/A`)).map((e) => e.name)).toEqual(["One.md"]);
  });
});

describe("safety", () => {
  it("never writes outside the vault", async () => {
    const fs = new MemoryFs();
    const h = harness(fs);
    await expect(h.run("notes.create", { folder: "../outside", title: "x" })).rejects.toThrow(
      NotesError,
    );
    await expect(h.run("notes.create", { folder: "/etc", title: "x" })).rejects.toThrow(NotesError);
    await expect(h.run("notes.get", { path: "../secret.md" })).rejects.toThrow(NotesError);
    await expect(h.run("notes.move", { path: "x.md", folder: "../../" })).rejects.toThrow(
      NotesError,
    );
    await expect(h.run("notes.restore", { trashPath: ".trash/../../x.md" })).rejects.toThrow(
      NotesError,
    );
    const n = await h.run<NoteSummary>("notes.create", { title: "../../etc/passwd" });
    expect(n.path).toBe("etc passwd.md");
    await expect(h.run("notes.folder.rename", { path: "", name: "x" })).rejects.toThrow();
    expect(await fs.exists("/outside")).toBe(false);
    expect(await fs.exists("/etc")).toBe(false);
    expect((await fs.list("/")).map((e) => e.name)).toEqual(["vault"]);
  });

  it("ignores dot-folders in lists, search and the folder tree", async () => {
    const h = await seeded({
      ".obsidian/workspace.md": "secret word",
      ".trash/Old.md": "secret word",
      "Visible.md": "public word",
    });
    expect(
      (await h.run<NoteSummary[]>("notes.list", { recursive: true })).map((n) => n.path),
    ).toEqual(["Visible.md"]);
    expect((await h.run<SearchResult>("notes.search", { query: "secret" })).hits).toEqual([]);
    expect((await h.run<FolderNode>("notes.folder.list")).children).toEqual([]);
    await expect(h.run("notes.get", { path: ".obsidian/workspace.md" })).rejects.toThrow(
      NotesError,
    );
  });
});

describe("links", () => {
  it("resolves like Obsidian: exact path, unique title, same folder, shortest path", async () => {
    const h = await seeded({
      "Idea.md": "",
      "A/Idea.md": "",
      "A/B/Idea.md": "",
      "A/Unique.md": "",
      "A/From.md": "",
      "C/From.md": "",
    });
    const r = async (link: string, from?: string) =>
      (await h.run<{ path: string | null }>("notes.resolve", { link, from })).path;
    expect(await r("Unique")).toBe("A/Unique.md");
    expect(await r("A/B/Idea")).toBe("A/B/Idea.md");
    expect(await r("B/Idea")).toBe("A/B/Idea.md");
    expect(await r("[[idea|alias]]", "A/From.md")).toBe("A/Idea.md");
    expect(await r("Idea", "C/From.md")).toBe("Idea.md");
    expect(await r("Idea#Heading")).toBe("Idea.md");
    expect(await r("Missing")).toBeNull();
  });

  it("returns backlinks with context", async () => {
    const h = await seeded({
      "Target.md": "x",
      "A.md": "line one\nsee [[Target#Sec|here]] for more\n",
      "B.md": "```\n[[Target]]\n```",
    });
    const d = await h.run<NoteDetail>("notes.get", { path: "Target.md" });
    expect(d.backlinks).toEqual([
      { path: "A.md", title: "A", folder: "", context: "see [[Target#Sec|here]] for more" },
    ]);
  });

  it("rename updates [[links]] to the note across the vault", async () => {
    const h = await seeded({
      "Old.md": "---\ntags: [a]\n---\nself [[#Top]]",
      "X/A.md":
        "---\nupdated: 2026-01-01\n---\n[[Old]] and [[old|alias]] and ![[Old#Part]] `[[Old]]`",
      "B.md": "[[X/../Old]] [[Other]]",
    });
    const r = await h.run<{ path: string; updatedNotes: string[] }>("notes.rename", {
      path: "Old.md",
      title: "New: name",
    });
    expect(r).toEqual({ path: "New name.md", updatedNotes: ["X/A.md"] });
    expect(await h.read("X/A.md")).toBe(
      "---\nupdated: 2026-01-01\n---\n[[New name]] and [[New name|alias]] and ![[New name#Part]] `[[Old]]`",
    );
    expect(await h.read("New name.md")).toBe("---\ntags: [a]\n---\nself [[#Top]]");
    expect(await h.fs.exists(`${ROOT}/Old.md`)).toBe(false);
    const d = await h.run<NoteDetail>("notes.get", { path: "New name.md" });
    expect(d.backlinks.map((b) => b.path)).toEqual(["X/A.md"]);
  });

  it("move keeps title links and rewrites path links and ambiguities", async () => {
    const h = await seeded({
      "Inbox/Spec.md": "[[Other]]",
      "Other.md": "",
      "Dest/Other.md": "",
      "A.md": "[[Spec]] [[Inbox/Spec]] [[Other]]",
    });
    const r = await h.run<{ path: string; updatedNotes: string[] }>("notes.move", {
      path: "Inbox/Spec.md",
      folder: "Dest",
    });
    expect(r.path).toBe("Dest/Spec.md");
    expect(await h.read("A.md")).toBe("[[Spec]] [[Spec]] [[Other]]");
    // From Dest/, [[Other]] would now mean Dest/Other.md — pinned to the vault root instead.
    expect(await h.read("Dest/Spec.md")).toBe("[[/Other]]");
    expect(r.updatedNotes).toEqual(["A.md", "Dest/Spec.md"]);
    const d = await h.run<NoteDetail>("notes.get", { path: "Dest/Spec.md" });
    expect(d.links[0]?.resolved).toBe("Other.md");
  });

  it("keeps existing links on their target when a new note makes a title ambiguous", async () => {
    const h = await seeded({ "A/Idea.md": "", "Z.md": "[[Idea]] [[Idea|i]]" });
    await h.run("notes.create", { title: "Idea" });
    expect(await h.read("Z.md")).toBe("[[A/Idea]] [[A/Idea|i]]");
  });
});

describe("trash", () => {
  it("deletes to .trash/ and restores to the original folder", async () => {
    const h = await seeded({ "P/Note.md": "body", "Ref.md": "[[Note]]" });
    const del = await h.run<{ trashPath: string }>("notes.delete", { path: "P/Note.md" });
    expect(del.trashPath).toBe(".trash/P/Note.md");
    expect(await h.read(".trash/P/Note.md")).toBe("body");
    expect((await h.run<NoteSummary[]>("notes.list", { folder: "P" })).length).toBe(0);
    expect(
      (await h.run<NoteDetail>("notes.get", { path: "Ref.md" })).links[0]?.resolved,
    ).toBeNull();
    expect(await h.read("Ref.md")).toBe("[[Note]]");
    expect(await h.run<TrashEntry[]>("notes.trash.list")).toEqual([
      { trashPath: ".trash/P/Note.md", originalPath: "P/Note.md", title: "Note" },
    ]);
    // A new note took the name meanwhile — the restored one gets a suffix.
    await h.run("notes.create", { folder: "P", title: "Note" });
    const back = await h.run<NoteSummary>("notes.restore", { trashPath: del.trashPath });
    expect(back.path).toBe("P/Note 2.md");
    expect(await h.run<TrashEntry[]>("notes.trash.list")).toEqual([]);
    await expect(h.run("notes.restore", { trashPath: del.trashPath })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("suffixes repeated deletions of the same path", async () => {
    const h = harness();
    await h.run("notes.create", { title: "X" });
    await h.run("notes.delete", { path: "X.md" });
    await h.run("notes.create", { title: "X" });
    const second = await h.run<{ trashPath: string }>("notes.delete", { path: "X.md" });
    expect(second.trashPath).toBe(".trash/X 2.md");
  });
});

describe("folders", () => {
  it("lists a tree with direct and total counts", async () => {
    const h = await seeded({
      "Root.md": "",
      "Minecraft Rust/Архітектура.md": "",
      "Minecraft Rust/Світ/Генерація.md": "",
      "Minecraft Rust/Світ/Біоми.md": "",
      "Ремонт/image.png": "",
    });
    await h.run("notes.folder.create", { path: "Огляди" });
    const tree = await h.run<FolderNode>("notes.folder.list");
    expect(tree).toEqual({
      path: "",
      name: "",
      notes: 1,
      total: 4,
      children: [
        {
          path: "Minecraft Rust",
          name: "Minecraft Rust",
          notes: 1,
          total: 3,
          children: [
            { path: "Minecraft Rust/Світ", name: "Світ", notes: 2, total: 2, children: [] },
          ],
        },
        { path: "Огляди", name: "Огляди", notes: 0, total: 0, children: [] },
        { path: "Ремонт", name: "Ремонт", notes: 0, total: 0, children: [] },
      ],
    });
    await expect(h.run("notes.folder.create", { path: "Огляди" })).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("ensure is idempotent and sanitizes names", async () => {
    const h = harness();
    expect(await h.run("notes.folder.ensure", { path: "Projects/Game: v2" })).toEqual({
      path: "Projects/Game v2",
      created: true,
    });
    expect(await h.run("notes.folder.ensure", { path: "Projects/Game: v2" })).toEqual({
      path: "Projects/Game v2",
      created: false,
    });
    expect(await h.fs.exists(`${ROOT}/Projects/Game v2`)).toBe(true);
  });

  it("renames a folder and fixes path links", async () => {
    const h = await seeded({
      "Old/Spec.md": "[[Old/Sub/Deep]]",
      "Old/Sub/Deep.md": "",
      "Old/pic.png": "bin",
      "Index.md": "[[Old/Spec]] [[Spec]] [[Deep]]",
    });
    const r = await h.run<{ path: string; moved: number; updatedNotes: string[] }>(
      "notes.folder.rename",
      { path: "Old", name: "New" },
    );
    expect(r).toEqual({ path: "New", moved: 2, updatedNotes: ["Index.md", "New/Spec.md"] });
    expect(await h.read("Index.md")).toBe("[[Spec]] [[Spec]] [[Deep]]");
    expect(await h.read("New/Spec.md")).toBe("[[Deep]]");
    expect(await h.read("New/pic.png")).toBe("bin");
    const tree = await h.run<FolderNode>("notes.folder.list");
    expect(tree.children.map((c) => [c.path, c.total])).toEqual([["New", 2]]);
    expect(tree.children[0]?.children.map((c) => c.path)).toEqual(["New/Sub"]);
  });

  it("deletes only empty folders unless asked to move contents to the parent", async () => {
    const h = await seeded({
      "P/Box/A.md": "[[B]]",
      "P/Box/Inner/C.md": "",
      "P/A.md": "taken",
      "B.md": "",
      "Ref.md": "[[P/Box/A]]",
    });
    await expect(h.run("notes.folder.delete", { path: "P/Box" })).rejects.toMatchObject({
      code: "conflict",
    });
    const r = await h.run<{ moved: number; updatedNotes: string[] }>("notes.folder.delete", {
      path: "P/Box",
      mode: "moveToParent",
    });
    expect(r.moved).toBe(2);
    expect(await h.read("P/A 2.md")).toBe("[[B]]");
    expect(await h.read("P/Inner/C.md")).toBe("");
    expect(await h.read("Ref.md")).toBe("[[A 2]]");
    expect(await h.fs.exists(`${ROOT}/P/Box`)).toBe(false);
    await h.run("notes.folder.create", { path: "Empty" });
    await h.run("notes.folder.delete", { path: "Empty" });
    expect(await h.fs.exists(`${ROOT}/Empty`)).toBe(false);
    await expect(h.run("notes.folder.delete", { path: "Nope" })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("list, pin, recent", () => {
  it("sorts and filters, pins without touching updated", async () => {
    const h = harness();
    await h.run("notes.create", { folder: "F", title: "Beta" });
    h.tick();
    await h.run("notes.create", { folder: "F", title: "Alpha" });
    h.tick();
    await h.run("notes.create", { folder: "F/Sub", title: "Gamma" });
    await h.fs.writeText(`${ROOT}/F/No dates.md`, "plain");
    await h.run("notes.rebuild");
    const titles = async (input: object) =>
      (await h.run<NoteSummary[]>("notes.list", input)).map((n) => n.title);
    expect(await titles({ folder: "F" })).toEqual(["Alpha", "Beta", "No dates"]);
    expect(await titles({ folder: "F", sort: "title" })).toEqual(["Alpha", "Beta", "No dates"]);
    expect(await titles({ folder: "F", recursive: true })).toEqual([
      "Gamma",
      "Alpha",
      "Beta",
      "No dates",
    ]);
    const before = await h.read("F/Beta.md");
    h.tick();
    const p = await h.run<NoteSummary>("notes.pin", { path: "F/Beta.md" });
    expect(p).toMatchObject({ pinned: true, updated: "2026-12-14T10:00:00.000Z" });
    expect(await h.read("F/Beta.md")).toBe(
      before.replace("---\n\n", "").replace(/---\n$/, "pinned: true\n---\n"),
    );
    expect(await titles({ folder: "F", pinned: true })).toEqual(["Beta"]);
    await h.run("notes.unpin", { path: "F/Beta.md" });
    expect(await h.read("F/Beta.md")).toBe(before);
    expect((await h.run<NoteSummary[]>("notes.recent", { limit: 2 })).map((n) => n.title)).toEqual([
      "Gamma",
      "Alpha",
    ]);
  });
});

describe("notes.search", () => {
  async function corpus() {
    const h = harness();
    await h.run("notes.create", {
      folder: "Minecraft Rust",
      title: "Формат чанків",
      body: "## Стиснення\nЧанк зберігається як zstd. Пам'ять обмежена.",
      tags: ["rust"],
    });
    h.tick(60);
    await h.run("notes.create", {
      folder: "Minecraft Rust",
      title: "Ідеї",
      body: "Генерація світу.\n\n```\nчанк у коді не рахується? рахується в тілі\n```",
    });
    h.tick(60);
    await h.run("notes.create", {
      folder: "Ремонт",
      title: "Кухня",
      body: "Купити плитку. #ремонт/кухня Згадка про чанки тут.",
    });
    return h;
  }

  it("ranks, snippets and groups-ready hits", async () => {
    const h = await corpus();
    const r = await h.run<SearchResult>("notes.search", { query: "чанк" });
    expect(r.hits.map((x) => [x.title, x.folder])).toEqual([
      ["Формат чанків", "Minecraft Rust"],
      ["Ідеї", "Minecraft Rust"], // exact word beats a prefix match
      ["Кухня", "Ремонт"],
    ]);
    const top = r.hits[0];
    expect(top?.titleRanges).toEqual([[7, 13]]);
    const snip = top?.snippets[0];
    expect(snip?.ranges.map(([a, b]) => snip.text.slice(a, b))).toEqual(["Чанк"]);
    expect(r.matches).toBe(r.hits.reduce((s, x) => s + x.matches, 0));
  });

  it("matches apostrophe variants and exact last word with trailing space", async () => {
    const h = await corpus();
    const q = async (query: string) =>
      (await h.run<SearchResult>("notes.search", { query })).hits.map((x) => x.title);
    expect(await q("памʼять")).toEqual(["Формат чанків"]);
    expect(await q("пам’ять")).toEqual(["Формат чанків"]);
    expect(await q("чанк ")).toEqual(["Ідеї", "Формат чанків"]); // tie → newer first
    expect(await q("стисн")).toEqual(["Формат чанків"]);
    expect(await q("zstd пам")).toEqual(["Формат чанків"]);
    expect(await q("немає такого")).toEqual([]);
  });

  it("filters by folder, tag and updated since", async () => {
    const h = await corpus();
    const q = async (input: object) =>
      (await h.run<SearchResult>("notes.search", input)).hits.map((x) => x.title);
    expect(await q({ query: "чанк", folder: "Ремонт" })).toEqual(["Кухня"]);
    expect(await q({ query: "чанк", tag: "#Ремонт" })).toEqual(["Кухня"]);
    expect(await q({ query: "", tag: "rust" })).toEqual(["Формат чанків"]);
    expect(await q({ query: "чанк", since: "2026-12-14T11:00:00Z" })).toEqual(["Ідеї", "Кухня"]);
    await expect(h.run("notes.search", { query: "x", since: "yesterday" })).rejects.toMatchObject({
      code: "invalid",
    });
    expect(await h.run("notes.tags")).toEqual([
      { tag: "rust", count: 1 },
      { tag: "ремонт/кухня", count: 1 },
    ]);
  });

  it("updates the index incrementally on writes", async () => {
    const h = await corpus();
    await h.run("notes.update", { path: "Ремонт/Кухня.md", body: "Тепер про фарбу." });
    const q = async (query: string) =>
      (await h.run<SearchResult>("notes.search", { query })).hits.map((x) => x.title);
    expect(await q("чанки ")).toEqual([]);
    expect(await q("фарбу")).toEqual(["Кухня"]);
    await h.run("notes.rename", { path: "Ремонт/Кухня.md", title: "Ванна" });
    expect(await q("кухня")).toEqual([]);
    expect(await q("ванна")).toEqual(["Ванна"]);
    await h.run("notes.delete", { path: "Ремонт/Ванна.md" });
    expect(await q("фарбу")).toEqual([]);
  });

  it("skips the Задачі.md task mirror (front matter lifeos: tasks) but still lists it", async () => {
    const fs = new MemoryFs();
    const mirror = (title: string) =>
      `---\nlifeos: tasks\nschemaVersion: 1\nproject: inbox\n---\n# Вхідні — задачі\n\n- [ ] ${title} ^ws-0190a000-0000-7000-8000-000000000001\n`;
    await fs.seed(`${ROOT}/Вхідні/Задачі.md`, mirror("Купити плитку"));
    await fs.seed(`${ROOT}/Вхідні/Плитка.md`, "Купити плитку в суботу");
    const h = harness(fs);
    const q = async (query: string) =>
      (await h.run<SearchResult>("notes.search", { query })).hits.map((x) => x.path);
    expect(await q("плитку")).toEqual(["Вхідні/Плитка.md"]);
    expect(await q("")).toEqual(["Вхідні/Плитка.md"]);
    const listed = await h.run<NoteSummary[]>("notes.list", { folder: "Вхідні" });
    expect(listed.map((n) => n.path).sort()).toEqual(["Вхідні/Задачі.md", "Вхідні/Плитка.md"]);
  });

  it("refreshes single files written outside the commands", async () => {
    const fs = new MemoryFs();
    await fs.seed(`${ROOT}/A.md`, "old words");
    const h = harness(fs);
    const q = async (query: string) =>
      (await h.run<SearchResult>("notes.search", { query })).hits.map((x) => x.path);
    expect(await q("old")).toEqual(["A.md"]);
    await fs.writeText(`${ROOT}/A.md`, "fresh words");
    await fs.seed(`${ROOT}/F/B.md`, "fresh too");
    expect(await q("fresh")).toEqual([]);
    expect(await h.run("notes.refresh", { paths: ["A.md", "F/B", "Gone.md"] })).toEqual({
      refreshed: ["A.md", "F/B.md"],
      removed: [],
    });
    expect((await q("fresh")).sort()).toEqual(["A.md", "F/B.md"]);
    await fs.remove(`${ROOT}/A.md`);
    expect(await h.run("notes.refresh", { paths: ["A.md"] })).toEqual({
      refreshed: [],
      removed: ["A.md"],
    });
    expect(await q("fresh")).toEqual(["F/B.md"]);
    await expect(h.run("notes.refresh", { paths: [".trash/A.md"] })).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("indexes 2000 notes × 2 KB in about a second", async () => {
    const fs = new MemoryFs();
    const words = "rust chunk world пам'ять генерація світу кухня плитка tokio async серце".split(
      " ",
    );
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let i = 0; i < 2000; i++) {
      let body = "";
      while (body.length < 2048) body += `${words[Math.floor(rnd() * words.length)]} n${i % 7} `;
      await fs.seed(`/big/F${i % 20}/Note ${i}.md`, `---\nupdated: 2026-01-01\n---\n${body}`);
    }
    const store = notesStore(fs, "/big");
    const t0 = performance.now();
    await store.ready();
    const built = performance.now() - t0;
    const t1 = performance.now();
    const r = await store.searchNotes({ query: "rust chu", limit: 20 });
    const searched = performance.now() - t1;
    expect(r.hits.length).toBe(20);
    expect(built).toBeLessThan(3000); // loose bound for slow CI; ~1 s target
    expect(searched).toBeLessThan(500);
  });
});

describe("agent", () => {
  it("turns mutating calls into proposals", async () => {
    const h = harness();
    const r = await h.registry.invoke("notes.create", { title: "From agent" }, h.ctx, {
      caller: "agent",
    });
    expect(r.status).toBe("proposed");
    expect(await h.run<NoteSummary[]>("notes.list")).toEqual([]);
    const read = await h.registry.invoke("notes.search", { query: "x" }, h.ctx, {
      caller: "agent",
    });
    expect(read.status).toBe("done");
    const mutating = notesCommands.filter((c) => c.mutates).map((c) => c.id);
    expect(mutating.sort()).toEqual(
      [
        "notes.create",
        "notes.update",
        "notes.rename",
        "notes.move",
        "notes.delete",
        "notes.restore",
        "notes.pin",
        "notes.unpin",
        "notes.folder.create",
        "notes.folder.ensure",
        "notes.folder.rename",
        "notes.folder.delete",
      ].sort(),
    );
  });
});

describe("node fs", () => {
  let dir: string | null = null;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  it("works on a real directory, atomically and only inside the vault", async () => {
    dir = await mkdtemp(join(tmpdir(), "notes-"));
    const root = join(dir, "vault");
    const h = harness(nodeFs, root);
    await h.run("notes.create", { folder: "A", title: "One", body: "[[Two]]" });
    await h.run("notes.create", { folder: "A", title: "Two" });
    await h.run("notes.update", { path: "A/One.md", body: "[[Two]] v2" });
    await h.run("notes.rename", { path: "A/Two.md", title: "Три" });
    expect(await readFile(join(root, "A", "One.md"), "utf8")).toContain("[[Три]] v2");
    expect((await readdir(join(root, "A"))).sort()).toEqual(["One.md", "Три.md"]);
    expect(await readdir(dir)).toEqual(["vault"]);
    // External change (Syncthing) → visible after rebuild.
    await writeFile(join(root, "A", "Ext.md"), "outside edit");
    await h.run("notes.rebuild");
    expect((await h.run<SearchResult>("notes.search", { query: "outside" })).hits[0]?.path).toBe(
      "A/Ext.md",
    );
  });
});

describe("notes.create from an agent proposal", () => {
  it("records the proposal in front matter and returns the same note on repeat", async () => {
    const h = harness();
    const apply = async () => {
      const r = await h.registry.invoke("notes.create", { title: "Ідея", body: "текст" }, h.ctx, {
        caller: "agent",
        confirmed: true,
        proposalId: "p-1",
      });
      if (r.status !== "done") throw new Error("not done");
      return r.output as NoteSummary;
    };
    const a = await apply();
    h.tick();
    const b = await apply();
    expect(b.path).toBe(a.path);
    expect(await h.run<NoteSummary[]>("notes.list")).toHaveLength(1);
    expect(await h.read(a.path)).toContain("proposal: p-1");
    // A fresh index over the same files (another session) still finds it.
    const fresh = harness(h.fs);
    const r = await fresh.registry.invoke("notes.create", { title: "Ідея" }, fresh.ctx, {
      caller: "agent",
      confirmed: true,
      proposalId: "p-1",
    });
    expect((r as { output: NoteSummary }).output.path).toBe(a.path);
    expect(await h.run<NoteSummary>("notes.create", { title: "Ідея" })).toMatchObject({
      path: "Ідея 2.md",
    });
  });
});
