import { describe, expect, it } from "vitest";
import { NotesError } from "./errors";
import { fmGet, fmSet, fmToRecord, parseNote, serializeNote } from "./frontmatter";
import { extractHeadings, extractInlineTags, extractLinks, previewOf } from "./markdown";
import { absPath, normalizeRel, sanitizeFolder, sanitizeName } from "./paths";
import {
  makeSnippets,
  normalizeWord,
  parseQuery,
  queryMatcher,
  SearchIndex,
  tokenize,
} from "./search";

describe("paths", () => {
  it("normalizes vault-relative paths", () => {
    expect(normalizeRel("a\\b/./c//d.md")).toBe("a/b/c/d.md");
    expect(normalizeRel("")).toBe("");
    expect(absPath("/vault/", "x/y.md")).toBe("/vault/x/y.md");
    expect(absPath("/vault", "")).toBe("/vault");
  });

  it.each([
    "../x",
    "a/../../x",
    "/etc/passwd",
    "C:/Windows",
    "c:x",
    "~/x",
    "a\0b",
    "a:b.md",
    "dir/x:stream.md",
    "a*b",
    "q?.md",
    'say"x".md',
    "a<b>",
    "a|b.md",
    "tab\there.md",
  ])("rejects %s", (p) => {
    expect(() => normalizeRel(p)).toThrow(NotesError);
  });

  it("sanitizes file names for Windows and Android", () => {
    expect(sanitizeName('  a/b: c*?"<>|  d  ')).toBe("a b c d");
    expect(sanitizeName("../../etc/passwd")).toBe("etc passwd");
    expect(sanitizeName("...")).toBe("Untitled");
    expect(sanitizeName("CON")).toBe("CON_");
    expect(sanitizeName("Ідея [[x]] #y")).toBe("Ідея x y");
    expect(sanitizeName("x".repeat(300))).toHaveLength(190);
    // 4-byte emoji: cut by UTF-8 bytes on code point boundaries, never a lone surrogate.
    const emoji = sanitizeName("😀".repeat(100));
    expect(new TextEncoder().encode(emoji).length).toBe(188);
    expect([...emoji].every((c) => c === "😀")).toBe(true);
    expect(
      new TextEncoder().encode(`${sanitizeName("ї".repeat(200))} 99.md`).length,
    ).toBeLessThanOrEqual(200);
    expect(sanitizeFolder("Проєкти//Ремонт: кухня/")).toBe("Проєкти/Ремонт кухня");
    expect(sanitizeFolder(".obsidian")).toBe("obsidian");
    expect(() => sanitizeFolder("a/../..")).toThrow(NotesError);
  });
});

describe("front matter", () => {
  const src = [
    "---",
    "title: Hello: world",
    "aliases: [One, 'Two, three', \"Four\"]",
    "tags:",
    "  - rust",
    "  - мова",
    "count: 3",
    "draft: false",
    "date: 2026-12-14",
    "cssclasses:",
    "nested:",
    "  a: 1",
    "  b: 2",
    "# comment",
    "zip: 01234",
    "---",
    "Body line",
  ].join("\n");

  it("parses a flat YAML subset and keeps the rest raw", () => {
    const p = parseNote(src);
    expect(p.body).toBe("Body line");
    expect(fmToRecord(p.frontMatter)).toEqual({
      title: "Hello: world",
      aliases: ["One", "Two, three", "Four"],
      tags: ["rust", "мова"],
      count: 3,
      draft: false,
      date: "2026-12-14",
      cssclasses: null,
      nested: "  a: 1\n  b: 2\n# comment",
      zip: "01234",
    });
    expect(src.slice(p.bodyOffset)).toBe("Body line");
  });

  it("round-trips unchanged files byte for byte", () => {
    const p = parseNote(src);
    expect(serializeNote(p.frontMatter, p.body)).toBe(src.replace("---\nBody", "---\nBody"));
  });

  it("keeps unknown keys and their order on update", () => {
    const p = parseNote(src);
    let fm = fmSet(p.frontMatter ?? [], "tags", ["a"]);
    fm = fmSet(fm, "updated", "2026-12-14T10:00:00.000Z");
    fm = fmSet(fm, "count", 4);
    const out = serializeNote(fm, p.body);
    const keys = out
      .split("\n")
      .filter((l) => /^[a-z]+:/.test(l))
      .map((l) => l.split(":")[0]);
    expect(keys).toEqual([
      "title",
      "aliases",
      "tags",
      "count",
      "draft",
      "date",
      "cssclasses",
      "nested",
      "zip",
      "updated",
    ]);
    expect(out).toContain("  a: 1\n  b: 2\n# comment\n");
    expect(out).toContain("tags:\n  - a\ncount: 4\n");
    const again = parseNote(out);
    expect(fmGet(again.frontMatter, "updated")).toBe("2026-12-14T10:00:00.000Z");
    expect(fmGet(again.frontMatter, "title")).toBe("Hello: world");
  });

  it("quotes strings that would change type", () => {
    const fm = [
      { key: "a", value: "true" },
      { key: "b", value: "12" },
      { key: "c", value: 'say "hi": now' },
      { key: "d", value: ["#x", "plain"] },
      { key: "e", value: "" },
    ];
    const out = serializeNote(fm, "");
    expect(out).toBe(
      '---\na: "true"\nb: "12"\nc: "say \\"hi\\": now"\nd:\n  - "#x"\n  - plain\ne: ""\n---\n',
    );
    expect(fmToRecord(parseNote(out).frontMatter)).toEqual({
      a: "true",
      b: "12",
      c: 'say "hi": now',
      d: ["#x", "plain"],
      e: "",
    });
  });

  it("treats files without a closed block as plain body", () => {
    expect(parseNote("---\na: 1\nno close").frontMatter).toBeNull();
    expect(parseNote("# Title\n---\n").frontMatter).toBeNull();
    expect(parseNote("---\n---\nx")).toMatchObject({ frontMatter: [], body: "x" });
  });
});

describe("markdown", () => {
  const body = [
    "# Head #notatag",
    "See [[Rust]] and [[Projects/Game|the game]], [[Spec#Chunks]] ![[img.png]].",
    "`[[inline code]]` #tag1 #мова/граматика (#in-parens) #123 a#b",
    "```rust",
    "// [[NotALink]] #nottag",
    "```",
    "## Second ##",
    "[[#Local]]",
  ].join("\n");

  it("extracts links outside code", () => {
    const links = extractLinks(body);
    expect(links.map((l) => [l.target, l.heading, l.alias, l.embed])).toEqual([
      ["Rust", null, null, false],
      ["Projects/Game", null, "the game", false],
      ["Spec", "Chunks", null, false],
      ["img.png", null, null, true],
      ["", "Local", null, false],
    ]);
    const first = links[0];
    expect(first && body.slice(first.start, first.end)).toBe("[[Rust]]");
  });

  it("extracts tags and headings", () => {
    expect(extractInlineTags(body).sort()).toEqual(
      ["in-parens", "notatag", "tag1", "мова/граматика"].sort(),
    );
    expect(extractHeadings(body)).toEqual([
      { level: 1, text: "Head #notatag", line: 0 },
      { level: 2, text: "Second", line: 6 },
    ]);
  });

  it("builds a preview from the first meaningful line", () => {
    expect(previewOf("\n# Title\n")).toBe("Title");
    expect(previewOf("```\ncode\n```")).toBe("code");
    expect(previewOf("- [ ] do [[Thing|it]]")).toBe("do it");
  });
});

describe("search", () => {
  it("normalizes Ukrainian and English words", () => {
    expect(normalizeWord("Пам’ять")).toBe("память");
    expect(normalizeWord("пам'ять")).toBe("память");
    expect(normalizeWord("памʼять")).toBe("память");
    expect(normalizeWord("Café")).toBe("cafe");
    expect(tokenize("Об'єкт, don't-stop 42")).toEqual(["обєкт", "dont", "stop", "42"]);
  });

  it("ranks title over heading over body and prefixes the last word", () => {
    const idx = new SearchIndex();
    idx.add("body.md", { title: "Other", headings: [], body: "about chunks and stuff" });
    idx.add("head.md", { title: "Notes", headings: ["Chunk format"], body: "x" });
    idx.add("title.md", { title: "Chunk format", headings: [], body: "x" });
    const ids = (q: string) => idx.search(parseQuery(q)).map((h) => h.id);
    expect(ids("chunk")).toEqual(["title.md", "head.md", "body.md"]);
    expect(ids("chunk ")).toEqual(["title.md", "head.md"]);
    expect(ids("format chu")).toEqual(["title.md", "head.md"]);
    expect(ids("nothing")).toEqual([]);
    idx.remove("title.md");
    expect(ids("chunk")).toEqual(["head.md", "body.md"]);
  });

  it("makes snippets with match ranges", () => {
    const text = `${"lorem ".repeat(20)}the Rust chunk\nformat ${"ipsum ".repeat(20)}`;
    const match = queryMatcher(parseQuery("rust chu"));
    const [s] = makeSnippets(text, match);
    expect(s).toBeDefined();
    if (!s) return;
    expect(s.text.startsWith("…")).toBe(true);
    expect(s.text.endsWith("…")).toBe(true);
    expect(s.text).not.toContain("\n");
    expect(s.ranges.map(([a, b]) => s.text.slice(a, b))).toEqual(["Rust", "chunk"]);
    expect(s.text.length).toBeLessThan(150);
    expect(text.slice(s.offset).startsWith(s.text.slice(1, 10))).toBe(true);
  });
});
