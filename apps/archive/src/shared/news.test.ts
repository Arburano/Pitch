import type { FeedEntry, FetchedPage } from "@study/providers";
import { describe, expect, it } from "vitest";
import {
  groupNewsByDay,
  localNewsStore,
  NEWS_CACHE_KEY,
  readerBlocks,
  readerContent,
} from "./news";

const entry: FeedEntry = {
  sourceId: "a",
  title: "Flutter 4",
  url: "https://e.com/a",
  summary: "A".repeat(300),
  publishedAt: new Date("2026-12-05T10:00:00Z"),
};
const page = (over: Partial<FetchedPage>): FetchedPage => ({
  url: "https://e.com/a",
  text: "",
  ...over,
});

describe("readerContent", () => {
  it("shows the feed's title and summary before the page arrives", () => {
    const r = readerContent(entry, "Site A", null, "en");
    expect(r).toMatchObject({ title: "Flutter 4", body: entry.summary });
    expect(r.meta).toContain("Site A");
  });

  it("strips a duplicated title heading and keeps a long page text", () => {
    const text = `## Flutter 4\n\n${"word ".repeat(80)}`;
    const r = readerContent(entry, "Site A", page({ text, siteName: "E" }), "en");
    expect(r.body.startsWith("word")).toBe(true);
    expect(r.meta.startsWith("E")).toBe(true);
  });

  it("prefers a longer feed summary, then the page description, over a short body", () => {
    expect(readerContent(entry, "S", page({ text: "short" }), "en").body).toBe(entry.summary);
    const noSummary = { ...entry, summary: "" };
    expect(
      readerContent(noSummary, "S", page({ text: "short", description: "A description" }), "en")
        .body,
    ).toBe("A description");
    expect(readerContent(noSummary, "S", page({ text: "short" }), "en").body).toBe("short");
  });
});

describe("localNewsStore", () => {
  it("round-trips through storage and survives broken JSON", async () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    const store = localNewsStore(storage);
    expect(store.read().entries).toEqual([]);
    await store.save({ entries: [entry], errors: { a: "x" }, digests: [] });
    expect((await store.load()).entries[0]?.publishedAt?.toISOString()).toBe(
      "2026-12-05T10:00:00.000Z",
    );
    mem.set(NEWS_CACHE_KEY, "{broken");
    expect(store.read().entries).toEqual([]);
  });
});

describe("groupNewsByDay", () => {
  it("groups newest-first entries by local day and skips undated ones", () => {
    const now = new Date(2026, 11, 6, 12);
    const at = (d: number, h: number, url: string): FeedEntry => ({
      ...entry,
      url,
      publishedAt: new Date(2026, 11, d, h),
    });
    const days = groupNewsByDay(
      [
        at(6, 10, "a"),
        at(6, 8, "b"),
        at(5, 20, "c"),
        { ...entry, url: "x", publishedAt: undefined },
      ],
      now,
      "en",
      { today: "Today", yesterday: "Yesterday" },
    );
    expect(days.map((d) => [d.label, d.entries.map((e) => e.url)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
    ]);
  });
});

describe("readerBlocks", () => {
  it("splits headings, lists, quotes and paragraphs", () => {
    expect(readerBlocks("## Title\n\nText line\nmore\n\n- a\n- b\n\n> quoted\n\n")).toEqual([
      { kind: "heading", text: "Title" },
      { kind: "paragraph", text: "Text line\nmore" },
      { kind: "list", items: ["a", "b"] },
      { kind: "quote", text: "quoted" },
    ]);
  });
});

describe("mock news platform", () => {
  it("reads all three seeded source kinds and makes a digest without network", async () => {
    const { mockNewsHttp, mockNewsLlm } = await import("../platform/mock");
    const { RateLimiter } = await import("@study/core");
    const { feedLimits, HttpFeedReader, PageFetcher } = await import("@study/providers");
    const { emptyNewsCache, makeDigest, refreshNews } = await import("@study/inbox");
    const { Source } = await import("@study/vault");
    const http = mockNewsHttp();
    const reader = new HttpFeedReader(new RateLimiter(feedLimits), http);
    const sources = [
      new Source({ id: "hn", type: "hackernews", handle: "front_page", watch: "daily" }),
      new Source({
        id: "v",
        type: "rss",
        handle: "https://www.theverge.com/rss/index.xml",
        watch: "daily",
      }),
      new Source({ id: "r", type: "subreddit", handle: "LocalLLaMA", watch: "daily" }),
    ];
    const now = new Date();
    const { cache } = await refreshNews(emptyNewsCache(), { reader, sources, now });
    expect(cache.errors).toEqual({});
    expect(new Set(cache.entries.map((e) => e.sourceId))).toEqual(new Set(["hn", "v", "r"]));
    const next = await makeDigest(cache, {
      llm: mockNewsLlm(0),
      period: "day",
      language: "en",
      sources,
      now,
    });
    expect(next?.digests[0]?.sections.length).toBeGreaterThan(0);
    const page = await new PageFetcher(http).fetch("https://news.example/x/1");
    expect(page.text.length).toBeGreaterThan(200);
  });
});
