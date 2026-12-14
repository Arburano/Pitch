import type { FolderNode } from "@study/notes-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { uk } from "../i18n/uk";
import {
  changedLabel,
  crumbsOf,
  findFolder,
  flattenFolders,
  folderOf,
  highlightParts,
  loadRecentSearches,
  noteDate,
  plainSnippet,
  plainText,
  pushRecent,
  saveRecentSearches,
  sizeLabel,
  titleOfPath,
} from "./notesFormat";

const t: TFunction = (key, params) =>
  uk[key].replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? ""));
const TZ = "Europe/Kyiv";
const NOW = Date.parse("2026-12-13T09:41:00Z"); // неділя, 11:41 у Києві

describe("noteDate", () => {
  it("shows time today, «Учора», a weekday this week and a date otherwise", () => {
    expect(noteDate("2026-12-13T09:42:00Z", "uk", t, NOW, TZ)).toBe("11:42");
    expect(noteDate("2026-12-12T20:00:00Z", "uk", t, NOW, TZ)).toBe("Учора");
    expect(noteDate("2026-12-09T10:00:00Z", "uk", t, NOW, TZ)).toBe("Ср");
    expect(noteDate("2026-12-01T10:00:00Z", "uk", t, NOW, TZ)).toMatch(/^1 груд/);
    expect(noteDate(null, "uk", t, NOW, TZ)).toBe("");
    expect(noteDate("nope", "uk", t, NOW, TZ)).toBe("");
  });

  it("changedLabel says when", () => {
    expect(changedLabel("2026-12-13T09:42:00Z", "uk", t, NOW, TZ)).toBe("змінено сьогодні, 11:42");
    expect(changedLabel(null, "uk", t, NOW, TZ)).toBe(uk["notes.changedUnknown"]);
  });
});

describe("helpers", () => {
  it("sizeLabel", () => {
    expect(sizeLabel(812, "uk", t)).toBe("812 Б");
    expect(sizeLabel(1229, "uk", t)).toBe("1,2 КБ");
  });

  it("paths", () => {
    expect(crumbsOf("A/B")).toEqual([
      { name: "A", path: "A" },
      { name: "B", path: "A/B" },
    ]);
    expect(crumbsOf("")).toEqual([]);
    expect(folderOf("A/B/N.md")).toBe("A/B");
    expect(folderOf("N.md")).toBe("");
    expect(titleOfPath("A/Формат чанків.md")).toBe("Формат чанків");
  });

  it("folder tree lookup and flattening", () => {
    const leaf: FolderNode = { path: "A/B", name: "B", notes: 1, total: 1, children: [] };
    const a: FolderNode = { path: "A", name: "A", notes: 2, total: 3, children: [leaf] };
    const root: FolderNode = { path: "", name: "", notes: 0, total: 3, children: [a] };
    expect(findFolder(root, "A/B")).toBe(leaf);
    expect(findFolder(root, "Z")).toBeNull();
    expect(flattenFolders(root).map((x) => [x.node.path, x.depth])).toEqual([
      ["A", 0],
      ["A/B", 1],
    ]);
  });

  it("recent searches: newest first, no duplicates, capped, broken storage tolerated", () => {
    expect(pushRecent(["a", "B"], " b ")).toEqual(["b", "a"]);
    expect(pushRecent(["a"], "  ")).toEqual(["a"]);
    expect(pushRecent(["1", "2", "3"], "4", 3)).toEqual(["4", "1", "2"]);
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
    saveRecentSearches(storage, ["x"]);
    expect(loadRecentSearches(storage)).toEqual(["x"]);
    saveRecentSearches(storage, []);
    expect(mem.size).toBe(0);
    expect(loadRecentSearches({ getItem: () => "{oops" })).toEqual([]);
  });

  it("highlightParts merges overlapping ranges and clamps", () => {
    expect(
      highlightParts("abcdefgh", [
        [5, 7],
        [1, 3],
        [2, 4],
        [6, 20],
      ]),
    ).toEqual([
      { text: "a", hit: false },
      { text: "bcd", hit: true },
      { text: "e", hit: false },
      { text: "fgh", hit: true },
    ]);
    expect(highlightParts("ab", [])).toEqual([{ text: "ab", hit: false }]);
  });
});

describe("plainSnippet", () => {
  it("drops inline markers and keeps match ranges on the same words", () => {
    const src = "…колонка **16×16×256** блоків, `pos` і [сайт](https://x.org) [[Чанк]]";
    const hit = src.indexOf("блоків");
    const r = plainSnippet(src, [[hit, hit + 6]]);
    expect(r.text).toBe("…колонка 16×16×256 блоків, pos і сайт [[Чанк]]");
    const [s, e] = r.ranges[0] ?? [0, 0];
    expect(r.text.slice(s, e)).toBe("блоків");
  });

  it("drops list, checkbox, quote and heading markers at the start", () => {
    expect(plainText("- [x] готово")).toBe("готово");
    expect(plainText("1. перший")).toBe("перший");
    expect(plainText("> цитата")).toBe("цитата");
    expect(plainText("## Заголовок")).toBe("Заголовок");
    expect(plainText("Без змін #тег")).toBe("Без змін #тег");
  });
});
