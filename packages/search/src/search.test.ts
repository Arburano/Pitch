import { describe, expect, it } from "vitest";
import {
  chunkText,
  cleanupDeck,
  dhash,
  documentText,
  duplicateGroups,
  type FileRef,
  fuse,
  hamming,
  type IndexRecord,
  type IndexStore,
  kindOf,
  nearest,
  packVector,
  planIndex,
  runIndex,
  safeQueue,
  similarity,
  Unavailable,
} from "./index";

const NOW = Date.UTC(2026, 11, 30);
const DAY = 86_400_000;
const vec = (...n: number[]) => packVector(n);
const record = (path: string, over: Partial<IndexRecord> = {}): IndexRecord => ({
  path,
  size: 1000,
  modified: NOW,
  kind: kindOf(path),
  model: "m",
  vectors: [vec(1, 0)],
  ...over,
});

describe("kinds and text", () => {
  it("розкладає файли по вкладках", () => {
    expect(
      ["a.JPG", "b.mkv", "c.opus", "d.zip", "e.md", "f.xlsx", "g.apk", "README"].map(kindOf),
    ).toEqual(["photo", "video", "audio", "document", "document", "document", "file", "file"]);
    expect(kindOf("C:\\x.y\\noext")).toBe("file");
  });

  it("ріже довгий текст по межах, без втрат", () => {
    const words = Array.from({ length: 900 }, (_, i) => `w${i}`);
    const chunks = chunkText(words.join(" "), 500, 80);
    expect(chunks.every((c) => c.length <= 500)).toBe(true);
    expect(new Set(chunks.join(" ").split(" "))).toEqual(new Set(words));
    expect(chunkText("x".repeat(1100), 500, 80).join("").length).toBeGreaterThanOrEqual(1100);
    expect(chunkText("  ")).toEqual([]);
    expect(documentText("t", "a | b\nc")).toBe("title: a   b c | text: t");
  });
});

describe("search", () => {
  it("стискає вектор і зберігає схожість", () => {
    expect(similarity(vec(0.6, 0.8), vec(0.6, 0.8))).toBeCloseTo(1, 3);
    expect(similarity(vec(1, 0), vec(0, 1))).toBe(0);
    expect(similarity(vec(1, 0), vec(1, 0, 0))).toBe(0);
    expect(similarity(vec(0, 0), vec(1, 0))).toBe(0);
  });

  it("бере найкращий шматок і зливає зі списком за словами", () => {
    const found = nearest(vec(1, 0), [
      { id: "a", vectors: [vec(0, 1), vec(1, 0.1)] },
      { id: "b", vectors: [vec(1, 1)] },
      { id: "c", vectors: [] },
    ]);
    expect(found.map((f) => f.id)).toEqual(["a", "b"]);
    expect(
      fuse([
        ["b", "z"],
        ["a", "b"],
      ]).map((f) => f.id)[0],
    ).toBe("b");
  });
});

describe("duplicates and cleanup", () => {
  const records = [
    record("p/big.jpg", { width: 4000, height: 3000, phash: "ffff0000ffff0000" }),
    record("p/small.jpg", { width: 800, height: 600, phash: "ffff0000ffff0001" }),
    record("p/other.jpg", { phash: "0000ffff0000ffff" }),
    record("d/a.pdf", { sha256: "h", size: 50 }),
    record("d/b.pdf", { sha256: "h", size: 50, modified: NOW - DAY }),
    record("s/1.jpg", { vectors: [vec(0, 1)], taken: NOW }),
    record("s/2.jpg", { vectors: [vec(0.1, 1)], taken: NOW + 60_000 }),
    record("s/later.jpg", { vectors: [vec(0, 1)], taken: NOW + DAY }),
    record("dl/old.exe", { modified: NOW - 60 * DAY, vectors: [] }),
    record("v/huge.mp4", { size: 900 * 1024 * 1024, vectors: [vec(1, 1)] }),
    record("p/Screenshot_1.png", { modified: NOW - 40 * DAY, vectors: [vec(-1, 0)] }),
  ];

  it("не дає видалити всі копії разом", () => {
    const groups = duplicateGroups(records);
    expect(safeQueue(["d/a.pdf", "d/b.pdf", "s/1.jpg", "s/2.jpg"], groups)).toEqual({
      remove: ["d/a.pdf", "s/1.jpg", "s/2.jpg"],
      spared: ["d/b.pdf"],
    });
  });

  it("не вважає однотонні картинки копіями", () => {
    const flat = (path: string): IndexRecord => ({
      path,
      size: path.length,
      modified: 1,
      kind: "photo",
      model: "m",
      vectors: [packVector([1, 0])],
      phash: "0000000000000000",
    });
    expect(duplicateGroups([flat("f/red.png"), flat("f/blue.png")])).toEqual([]);
  });

  it("рахує відбиток зображення", () => {
    const up = Array.from({ length: 72 }, (_, i) => i % 9);
    expect(dhash(up)).toBe("ffffffffffffffff");
    expect(dhash(up.map((v) => 8 - v))).toBe("0000000000000000");
  });

  it("рахує біти відмінності", () => {
    expect(hamming("ff", "fe")).toBe(1);
    expect(hamming("ff", "fff")).toBe(Number.POSITIVE_INFINITY);
  });

  it("групує однакові байти, копії й серії, лишаючи найкращий першим", () => {
    expect(duplicateGroups(records)).toEqual([
      { type: "exact", paths: ["d/b.pdf", "d/a.pdf"] },
      { type: "copy", paths: ["p/big.jpg", "p/small.jpg"] },
      { type: "series", paths: ["s/1.jpg", "s/2.jpg"] },
    ]);
  });

  it("не пропонує оригінал і вже вирішене", () => {
    const deck = cleanupDeck(records, new Map([["s/2.jpg", "keep"]]), NOW);
    expect(deck.map((c) => [c.path, c.reason])).toEqual([
      ["d/a.pdf", "exact"],
      ["p/small.jpg", "copy"],
      ["dl/old.exe", "installer"],
      ["v/huge.mp4", "large"],
      ["p/Screenshot_1.png", "screenshot"],
    ]);
    expect(deck[0]?.keeps).toBe("d/b.pdf");
  });
});

describe("indexer", () => {
  const file = (path: string, modified = 1): FileRef => ({ path, size: 10, modified });
  const memory = (initial: IndexRecord[] = []) => {
    const map = new Map(initial.map((r) => [r.path, r]));
    const store: IndexStore = {
      list: async () => [...map.values()],
      put: async (r) => void map.set(r.path, r),
      remove: async (p) => void map.delete(p),
    };
    return { map, store };
  };

  it("рахує нове, змінене й пораховане іншою моделлю; тексти першими", () => {
    const known = [
      record("same.md", { size: 10, modified: 1 }),
      record("changed.md", { size: 10, modified: 1 }),
      record("oldmodel.md", { size: 10, modified: 1, model: "old" }),
      record("gone.md"),
    ];
    const plan = planIndex(
      [file("same.md"), file("changed.md", 2), file("oldmodel.md"), file("new.mp4", 9)],
      known,
      "m",
    );
    expect(plan.read.map((f) => f.path)).toEqual(["changed.md", "oldmodel.md", "new.mp4"]);
    expect(plan.remove).toEqual(["gone.md"]);
  });

  it("зберігає кожен файл, переживає помилку й не повторює її", async () => {
    const { map, store } = memory();
    const embedder = {
      model: "m",
      read: async (f: FileRef) => {
        if (f.path === "bad.jpg") throw new Error("corrupt");
        return { vectors: [vec(1, 0)] };
      },
    };
    const files = [file("a.md"), file("bad.jpg")];
    expect(await runIndex(files, store, embedder)).toEqual({ done: 2, total: 2, failed: 1 });
    expect(map.get("bad.jpg")?.error).toBe("corrupt");
    expect((await runIndex(files, store, embedder)).total).toBe(0);
  });

  it("без моделі зупиняється й нічого не позначає зламаним", async () => {
    const { map, store } = memory();
    const embedder = {
      model: "m",
      read: async () => {
        throw new Unavailable("offline");
      },
    };
    await expect(runIndex([file("a.md")], store, embedder)).rejects.toThrow("offline");
    expect(map.size).toBe(0);
  });

  it("зупиняється за сигналом і поважає ліміт", async () => {
    const { map, store } = memory();
    const embedder = { model: "m", read: async () => ({ vectors: [] }) };
    const files = [file("a.md"), file("b.md"), file("c.md")];
    await runIndex(files, store, embedder, { limit: 2 });
    expect(map.size).toBe(2);
    const stop = new AbortController();
    stop.abort();
    expect((await runIndex(files, store, embedder, { signal: stop.signal })).done).toBe(0);
  });
});
