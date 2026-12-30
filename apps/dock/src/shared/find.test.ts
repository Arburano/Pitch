import { type IndexRecord, packVector } from "@study/search";
import { describe, expect, it } from "vitest";
import { agentHits, findFiles } from "./find";
import { clock, fileName, folderName, formatSize } from "./format";

const record = (path: string, v: number[], over: Partial<IndexRecord> = {}): IndexRecord => ({
  path,
  size: 1,
  modified: 1,
  kind: "document",
  model: "m",
  vectors: [packVector(v)],
  ...over,
});

const records = [
  record("/a/dog.jpg", [1, 0]),
  record("/a/щоденник.md", [0, 1], { snippets: ["Пес побіг уздовж річки"] }),
  record("/a/бюджет.xlsx", [0, -1]),
  record("/a/річка.heic", [1, 0], { error: "codec" }),
];

describe("findFiles", () => {
  it("зливає зміст і слова; файл з обох списків вище", () => {
    const hits = findFiles(records, "річка", packVector([0, 1]));
    expect(hits[0]?.record.path).toBe("/a/щоденник.md");
    expect(hits.map((h) => h.record.path)).toContain("/a/річка.heic");
  });

  it("без вектора шукає лише за словами", () => {
    expect(findFiles(records, "бюджет", null).map((h) => h.record.path)).toEqual([
      "/a/бюджет.xlsx",
    ]);
    expect(findFiles(records, "", null)).toEqual([]);
  });
});

describe("format", () => {
  it("назви, розміри, час", () => {
    expect(fileName("C:\\x\\y.txt")).toBe("y.txt");
    expect(folderName("/home/u/Фото/Карпати/1.jpg")).toBe("Фото / Карпати");
    expect(formatSize(3 * 1024 * 1024, "en")).toBe("3 MB");
    expect(formatSize(1536, "en")).toBe("1.5 KB");
    expect(clock(68)).toBe("1:08");
  });
});

describe("agentHits", () => {
  it("фільтрує за типом і віддає уривок, що збігся", () => {
    const hits = agentHits(records, { query: "річка", kinds: ["document"], limit: 3 }, null);
    expect(hits.find((h) => h.path === "/a/щоденник.md")).toEqual({
      path: "/a/щоденник.md",
      kind: "document",
      snippet: "Пес побіг уздовж річки",
    });
    expect(agentHits(records, { query: "річка", kinds: ["audio"], limit: 3 }, null)).toEqual([]);
  });
});
