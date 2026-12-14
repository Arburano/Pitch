import { Registry } from "@study/commands";
import { MemoryFs, type VaultFs } from "@study/vault";
import { describe, expect, it } from "vitest";
import {
  type FolderNode,
  fmSet,
  type NoteDetail,
  type NoteSummary,
  type NotesCtx,
  notesCommands,
  parseNote,
  type Resolution,
  type SearchResult,
  serializeNote,
  tokenize,
} from "./index";

const ROOT = "/vault";

/** MemoryFs, що вміє падати: `list` N разів, `readText` для обраних шляхів. */
class FlakyFs extends MemoryFs {
  failList = 0;
  readonly failRead = new Set<string>();
  override async list(path: string) {
    if (this.failList > 0) {
      this.failList--;
      throw new Error("EIO: list");
    }
    return super.list(path);
  }
  override async readText(path: string) {
    if (this.failRead.has(path)) throw new Error(`EIO: ${path}`);
    return super.readText(path);
  }
}

/** ФС, де `rename` не перезаписує наявний файл (як деякі адаптери Android). */
class NoOverwriteFs extends MemoryFs {
  override async rename(from: string, to: string) {
    if (await this.exists(to)) throw new Error(`EEXIST: ${to}`);
    return super.rename(from, to);
  }
}

async function harness(files: Record<string, string> = {}, fs: MemoryFs = new MemoryFs()) {
  for (const [p, c] of Object.entries(files)) await fs.seed(`${ROOT}/${p}`, c);
  const ctx: NotesCtx = {
    fs: fs as VaultFs,
    root: ROOT,
    now: () => new Date("2026-12-14T10:00:00Z"),
  };
  const registry = new Registry(notesCommands);
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  return { fs, run, read: (rel: string) => fs.readText(`${ROOT}/${rel}`) };
}

const TS = "2026-12-14T10:00:00.000Z";

describe("1. index build failures are retryable", () => {
  it("a failed first build does not brick the store", async () => {
    const fs = new FlakyFs();
    const h = await harness({ "A.md": "a" }, fs);
    fs.failList = 1;
    await expect(h.run("notes.list")).rejects.toThrow("EIO");
    expect((await h.run<NoteSummary[]>("notes.list")).map((n) => n.path)).toEqual(["A.md"]);
  });

  it("rebuild works even when the first build failed", async () => {
    const fs = new FlakyFs();
    const h = await harness({ "A.md": "a" }, fs);
    fs.failList = 1;
    await expect(h.run("notes.rebuild")).rejects.toThrow("EIO");
    expect(await h.run("notes.rebuild")).toEqual({ notes: 1, folders: 0, skipped: [] });
  });

  it("one unreadable note is skipped, not fatal", async () => {
    const fs = new FlakyFs();
    const h = await harness({ "A.md": "a", "Bad.md": "b", "bad:name.md": "c" }, fs);
    fs.failRead.add(`${ROOT}/Bad.md`);
    expect(await h.run("notes.rebuild")).toEqual({
      notes: 1,
      folders: 0,
      skipped: ["Bad.md", "bad:name.md"],
    });
  });
});

describe("2. line endings and BOM", () => {
  it("keeps CRLF in front matter and the body byte for byte", async () => {
    const h = await harness({ "W.md": "---\r\ntitle: x\r\n---\r\nbody\r\nline2\r\n" });
    await h.run("notes.update", { path: "W.md", tags: ["a"] });
    expect(await h.read("W.md")).toBe(
      `---\r\ntitle: x\r\ntags:\r\n  - a\r\nupdated: ${TS}\r\n---\r\nbody\r\nline2\r\n`,
    );
    await h.run("notes.pin", { path: "W.md" });
    expect(await h.read("W.md")).toBe(
      `---\r\ntitle: x\r\ntags:\r\n  - a\r\nupdated: ${TS}\r\npinned: true\r\n---\r\nbody\r\nline2\r\n`,
    );
  });

  it("uses the body's EOL for a new block", async () => {
    const h = await harness({ "P.md": "a\r\nb" });
    await h.run("notes.update", { path: "P.md", tags: ["t"] });
    expect(await h.read("P.md")).toBe(`---\r\ntags:\r\n  - t\r\nupdated: ${TS}\r\n---\r\na\r\nb`);
  });

  it("keeps a BOM (when the fs returns it, as nodeFs does)", () => {
    const p = parseNote("\uFEFF---\r\nx: 1\r\n---\r\nb");
    expect(p).toMatchObject({ bom: true, eol: "\r\n", body: "b" });
    expect(serializeNote(fmSet(p.frontMatter ?? [], "pinned", true), p.body, p)).toBe(
      "\uFEFF---\r\nx: 1\r\npinned: true\r\n---\r\nb",
    );
  });
});

describe("3. folders are case-insensitive", () => {
  it("reuses the existing casing and refuses case-only duplicates", async () => {
    const h = await harness({ "Foo/A.md": "", "Other/X.md": "" });
    await expect(h.run("notes.folder.create", { path: "foo" })).rejects.toMatchObject({
      code: "conflict",
    });
    const n = await h.run<NoteSummary>("notes.create", { folder: "FOO", title: "B" });
    expect(n.path).toBe("Foo/B.md");
    expect(await h.run("notes.folder.ensure", { path: "foo/Bar" })).toEqual({
      path: "Foo/Bar",
      created: true,
    });
    expect(await h.run("notes.folder.ensure", { path: "FOO/bar" })).toEqual({
      path: "Foo/Bar",
      created: false,
    });
    const m = await h.run<{ path: string }>("notes.move", { path: "Other/X.md", folder: "foo" });
    expect(m.path).toBe("Foo/X.md");
    await expect(
      h.run("notes.folder.rename", { path: "Other", name: "FOO" }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await h.run<NoteSummary[]>("notes.list", { folder: "foo" })).length).toBe(3);
    const tree = await h.run<FolderNode>("notes.folder.list");
    expect(tree.children.map((c) => c.path)).toEqual(["Foo", "Other"]);
    expect((await h.fs.list(ROOT)).map((e) => e.name).sort()).toEqual(["Foo", "Other"]);
    // A case-only rename of the folder itself is allowed.
    expect(await h.run("notes.folder.rename", { path: "other", name: "OTHER" })).toMatchObject({
      path: "OTHER",
    });
  });
});

describe("4. escaped pipe in table links", () => {
  it("resolves, backlinks and rewrites [[B\\|alias]] keeping the escape", async () => {
    const h = await harness({ "T.md": "| col |\n| --- |\n| [[B\\|x]] |\n", "B.md": "" });
    const t = await h.run<NoteDetail>("notes.get", { path: "T.md" });
    expect(t.links[0]).toMatchObject({ target: "B", alias: "x", resolved: "B.md" });
    expect(
      (await h.run<NoteDetail>("notes.get", { path: "B.md" })).backlinks.map((b) => b.path),
    ).toEqual(["T.md"]);
    const r = await h.run<{ updatedNotes: string[] }>("notes.rename", { path: "B.md", title: "C" });
    expect(r.updatedNotes).toEqual(["T.md"]);
    expect(await h.read("T.md")).toBe("| col |\n| --- |\n| [[C\\|x]] |\n");
  });
});

describe("5. ambiguous and broken links are visible", () => {
  it("flags ambiguous resolution with candidates", async () => {
    const h = await harness({ "x/A.md": "", "y/A.md": "", "R.md": "[[A]] [[x/A]]" });
    expect(await h.run<Resolution>("notes.resolve", { link: "A" })).toEqual({
      path: "x/A.md",
      ambiguous: true,
      candidates: ["x/A.md", "y/A.md"],
    });
    expect(await h.run<Resolution>("notes.resolve", { link: "x/A" })).toMatchObject({
      path: "x/A.md",
      ambiguous: false,
    });
    const r = await h.run<NoteDetail>("notes.get", { path: "R.md" });
    expect(r.ambiguousLinks.map((l) => [l.target, l.resolved])).toEqual([["A", "x/A.md"]]);
  });

  it("delete does not retarget links to a same-named note", async () => {
    const h = await harness({ "x/A.md": "", "y/A.md": "", "R.md": "[[A]] and [[A|alias]]" });
    const d = await h.run<{ trashPath: string; brokenLinks: string[]; updatedNotes: string[] }>(
      "notes.delete",
      { path: "x/A.md" },
    );
    expect(d).toEqual({
      trashPath: ".trash/x/A.md",
      brokenLinks: ["R.md"],
      updatedNotes: ["R.md"],
    });
    expect(await h.read("R.md")).toBe("[[/x/A]] and [[/x/A|alias]]");
    const r = await h.run<NoteDetail>("notes.get", { path: "R.md" });
    expect(r.links.map((l) => l.resolved)).toEqual([null, null]);
    await h.run("notes.restore", { trashPath: d.trashPath });
    const back = await h.run<NoteDetail>("notes.get", { path: "R.md" });
    expect(back.links.map((l) => l.resolved)).toEqual(["x/A.md", "x/A.md"]);
  });

  it("reports broken links without rewriting when nothing else matches", async () => {
    const h = await harness({ "T.md": "", "S.md": "[[T]]" });
    const d = await h.run("notes.delete", { path: "T.md" });
    expect(d).toEqual({ trashPath: ".trash/T.md", brokenLinks: ["S.md"], updatedNotes: [] });
    expect(await h.read("S.md")).toBe("[[T]]");
  });
});

describe("6. atomic write fallback", () => {
  it("saves when rename cannot overwrite an existing file", async () => {
    const h = await harness({ "Ref.md": "[[N]]" }, new NoOverwriteFs());
    await h.run("notes.create", { title: "N", body: "one" });
    await h.run("notes.update", { path: "N.md", body: "two" });
    expect(await h.read("N.md")).toContain("---\ntwo");
    await h.run("notes.rename", { path: "N.md", title: "M" });
    expect(await h.read("Ref.md")).toBe("[[M]]");
    await h.run("notes.pin", { path: "M.md" });
    expect(await h.read("M.md")).toContain("pinned: true");
    expect((await h.fs.list(ROOT)).map((e) => e.name).sort()).toEqual(["M.md", "Ref.md"]);
  });
});

describe("7. unparsable front matter", () => {
  it("keeps the raw block, edits only the body, refuses tags/pin", async () => {
    const h = await harness({ "Bad.md": "---\nfoo bar\n---\ntext" });
    const d = await h.run<NoteDetail>("notes.get", { path: "Bad.md" });
    expect(d).toMatchObject({ frontMatterInvalid: true, body: "text", frontMatter: {} });
    await h.run("notes.update", { path: "Bad.md", body: "new" });
    expect(await h.read("Bad.md")).toBe("---\nfoo bar\n---\nnew");
    await expect(h.run("notes.update", { path: "Bad.md", tags: ["x"] })).rejects.toMatchObject({
      code: "frontmatter_invalid",
    });
    await expect(h.run("notes.pin", { path: "Bad.md" })).rejects.toMatchObject({
      code: "frontmatter_invalid",
    });
    expect(await h.read("Bad.md")).toBe("---\nfoo bar\n---\nnew");
  });
});

describe("8. names and path segments", () => {
  it("limits file names to 200 UTF-8 bytes and rejects forbidden characters", async () => {
    const h = await harness();
    const a = await h.run<NoteSummary>("notes.create", { title: "Ї".repeat(300) });
    const b = await h.run<NoteSummary>("notes.create", { title: "Ї".repeat(300) });
    for (const n of [a, b])
      expect(new TextEncoder().encode(n.path).length).toBeLessThanOrEqual(200);
    expect(b.path.endsWith(" 2.md")).toBe(true);
    for (const path of ["a:b.md", "x/y?.md", "c*.md"]) {
      await expect(h.run("notes.get", { path })).rejects.toMatchObject({ code: "invalid" });
      await expect(h.run("notes.update", { path, body: "x" })).rejects.toMatchObject({
        code: "invalid",
      });
    }
    await expect(h.run("notes.restore", { trashPath: ".trash/a:b.md" })).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

describe("9. Ukrainian letters stay distinct in search", () => {
  it("does not merge й/и, ї/і, ґ/г; still folds Latin accents and apostrophes", async () => {
    expect(tokenize("йти ити їжа іжа ґанок ганок")).toEqual([
      "йти",
      "ити",
      "їжа",
      "іжа",
      "ґанок",
      "ганок",
    ]);
    expect(tokenize("йти")).toEqual(["йти"]); // NFD input
    expect(tokenize("Café pam’yat'")).toEqual(["cafe", "pamyat"]);
    const h = await harness({ "Йти.md": "", "Ити.md": "", "Ґанок.md": "", "Ганок.md": "" });
    const q = async (query: string) =>
      (await h.run<SearchResult>("notes.search", { query })).hits.map((x) => x.title);
    expect(await q("йти")).toEqual(["Йти"]);
    expect(await q("ити")).toEqual(["Ити"]);
    expect(await q("ґанок")).toEqual(["Ґанок"]);
  });
});

describe("10. folder delete never drops hidden entries", () => {
  it("refuses empty-mode delete with hidden entries", async () => {
    const h = await harness({ "E/.obsidian/x.json": "{}", "E/.n.md.abc.tmp": "t" });
    await expect(h.run("notes.folder.delete", { path: "E" })).rejects.toMatchObject({
      code: "hidden_entries",
    });
    expect(await h.read("E/.obsidian/x.json")).toBe("{}");
  });

  it("moves hidden entries along with contents to the parent", async () => {
    const h = await harness({
      "P/Box/.hidden.txt": "h",
      "P/Box/.cfg/a.json": "{}",
      "P/Box/N.md": "n",
    });
    await h.run("notes.folder.delete", { path: "P/Box", mode: "moveToParent" });
    expect(await h.read("P/.hidden.txt")).toBe("h");
    expect(await h.read("P/.cfg/a.json")).toBe("{}");
    expect(await h.read("P/N.md")).toBe("n");
    expect(await h.fs.exists(`${ROOT}/P/Box`)).toBe(false);
  });
});
