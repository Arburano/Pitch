import { readFileSync } from "node:fs";
import type { FeedEntry, FeedReader, Llm } from "@study/providers";
import { MemoryFs, Source, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import {
  availablePresets,
  emptyNewsCache,
  entriesForPeriod,
  isNewsStale,
  makeDigest,
  mergeNews,
  NEWS_PRESETS,
  type NewsCache,
  newsCacheFromJson,
  newsCacheToJson,
  parseNewsCache,
  planSave,
  refreshNews,
  saveNewsEntry,
} from "./news";

// biome-ignore lint/suspicious/noExplicitAny: fixture JSON is untyped
type Case = Record<string, any>;
const fixture = JSON.parse(
  readFileSync(new URL("../../../docs/port/fixtures/ui-news.json", import.meta.url), "utf8"),
) as Case;

const toEntry = (e: Case): FeedEntry => ({
  sourceId: e.sourceId,
  title: e.title,
  url: e.url,
  summary: e.summary ?? "",
  ...(e.publishedAt ? { publishedAt: new Date(e.publishedAt) } : {}),
});

describe("mergeNews parity (ui-news.json, keep 35 days / 800)", () => {
  const now = new Date(fixture.merge.now);
  for (const c of fixture.merge.cases as Case[]) {
    it(c.name, () => {
      const out = mergeNews(c.old.map(toEntry), c.fresh.map(toEntry), now, {
        keepDays: fixture.merge.keepDays,
        maxEntries: fixture.merge.maxEntries,
      });
      expect(out.map((e) => e.url)).toEqual(c.expectUrls);
      for (const x of c.expect as Case[]) {
        expect(out.find((e) => e.url === x.url)?.publishedAt?.toISOString()).toBe(
          new Date(x.publishedAt).toISOString(),
        );
      }
    });
  }
});

describe("mergeNews defaults (30 days, 500 entries)", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const at = (url: string, ms: number): FeedEntry => ({
    sourceId: "s",
    title: url,
    url,
    summary: "",
    publishedAt: new Date(now.getTime() - ms),
  });
  it("drops entries older than 30 days, keeps exactly 30", () => {
    const day = 86_400_000;
    const out = mergeNews([at("edge", 30 * day), at("stale", 30 * day + 1)], [], now);
    expect(out.map((e) => e.url)).toEqual(["edge"]);
  });
  it("trims to 500, newest first", () => {
    const many = Array.from({ length: 520 }, (_, i) => at(`u${i}`, i * 60_000));
    const out = mergeNews([], many, now);
    expect(out).toHaveLength(500);
    expect(out[0]?.url).toBe("u0");
    expect(out[499]?.url).toBe("u499");
  });
});

describe("staleness and cache json", () => {
  it("is stale when never fetched or older than 30 minutes", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    expect(isNewsStale(emptyNewsCache(), now)).toBe(true);
    expect(isNewsStale({ ...emptyNewsCache(), fetchedAt: "2026-12-06T11:31:00Z" }, now)).toBe(
      false,
    );
    expect(isNewsStale({ ...emptyNewsCache(), fetchedAt: "2026-12-06T11:29:00Z" }, now)).toBe(true);
  });
  it("round-trips and tolerates garbage", () => {
    const cache: NewsCache = {
      entries: [
        toEntry({ sourceId: "a", title: "T", url: "u", publishedAt: "2026-12-06T10:00:00Z" }),
      ],
      fetchedAt: "2026-12-06T11:00:00.000Z",
      errors: { a: "boom" },
      digests: [
        {
          period: "day",
          generatedAt: "2026-12-06T11:00:00.000Z",
          headline: "H",
          sections: [{ title: "S", points: [{ text: "P", refs: [1] }] }],
          entryUrls: ["u"],
        },
      ],
    };
    expect(newsCacheFromJson(JSON.parse(JSON.stringify(newsCacheToJson(cache))))).toEqual(cache);
    expect(parseNewsCache("{not json")).toEqual(emptyNewsCache());
    expect(parseNewsCache(null)).toEqual(emptyNewsCache());
    expect(newsCacheFromJson({ entries: [1, { url: "x" }], digests: "no" })).toEqual(
      emptyNewsCache(),
    );
  });
});

const src = (id: string, type: string, handle: string, watch = "daily") =>
  new Source({ id, type, handle, watch });

describe("refreshNews", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const entry = (sourceId: string, url: string): FeedEntry => ({
    sourceId,
    title: url,
    url,
    summary: "",
    publishedAt: new Date("2026-12-06T10:00:00Z"),
  });
  const reader: FeedReader = {
    async read(s) {
      if (s.id === "bad") throw new Error("no feed");
      return [entry(s.id, `https://x/${s.id}`)];
    },
  };
  const sources = [
    src("a", "rss", "https://a"),
    src("bad", "rss", "https://bad"),
    src("off", "rss", "https://off", "off"),
    src("odd", "unknown", "x"),
  ];

  it("reads enabled readable sources, isolates failures, sets fetchedAt", async () => {
    const r = await refreshNews(
      { ...emptyNewsCache(), errors: { a: "old", gone: "x" } },
      { reader, sources, now },
    );
    expect(r.cache.entries.map((e) => e.url)).toEqual(["https://x/a"]);
    expect(r.cache.errors).toEqual({ gone: "x", bad: "no feed" });
    expect(r.cache.fetchedAt).toBe(now.toISOString());
    expect(r.added).toBe(1);
  });

  it("with `only` reads one source and leaves fetchedAt", async () => {
    const r = await refreshNews(
      { ...emptyNewsCache(), fetchedAt: "2026-12-06T11:50:00.000Z" },
      { reader, sources, now, only: "a" },
    );
    expect(r.cache.fetchedAt).toBe("2026-12-06T11:50:00.000Z");
    expect(r.cache.entries).toHaveLength(1);
    expect(r.cache.errors).toEqual({});
  });
});

describe("digest over the cache", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const at = (url: string, hoursAgo: number): FeedEntry => ({
    sourceId: "a",
    title: url,
    url,
    summary: "",
    publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000),
  });
  class FakeLlm implements Llm {
    readonly model = "fake";
    prompt = "";
    calls = 0;
    async generateJson(req: { prompt: string }) {
      this.calls++;
      this.prompt = req.prompt;
      return { headline: "H", sections: [{ title: "S", points: [{ text: "P", refs: [1] }] }] };
    }
  }

  it("passes entries newest first and replaces the same period", async () => {
    const cache: NewsCache = {
      ...emptyNewsCache(),
      entries: [at("old", 9), at("new", 1), at("mid", 5)],
    };
    expect(entriesForPeriod(cache.entries, "day", now).map((e) => e.url)).toEqual([
      "new",
      "mid",
      "old",
    ]);
    const llm = new FakeLlm();
    const sources = [src("a", "rss", "https://a.example")];
    const first = await makeDigest(cache, { llm, period: "day", language: "uk", sources, now });
    expect(llm.prompt).toContain("[1] new (a.example)");
    expect(first?.digests[0]?.entryUrls).toEqual(["new", "mid", "old"]);
    const again = await makeDigest(first as NewsCache, {
      llm,
      period: "hours4",
      language: "en",
      sources,
      now,
    });
    expect(again?.digests.map((d) => d.period)).toEqual(["day", "hours4"]);
    const redo = await makeDigest(again as NewsCache, {
      llm,
      period: "day",
      language: "uk",
      sources,
      now,
    });
    expect(redo?.digests.map((d) => d.period)).toEqual(["hours4", "day"]);
  });

  it("makes no digest and no call for an empty period", async () => {
    const llm = new FakeLlm();
    const r = await makeDigest(
      { ...emptyNewsCache(), entries: [at("old", 100)] },
      { llm, period: "day", language: "uk", sources: [], now },
    );
    expect(r).toBeNull();
    expect(llm.calls).toBe(0);
  });
});

describe("sources (ui-news.json)", () => {
  it("hides a preset when a source with the same type|handle exists", () => {
    expect(NEWS_PRESETS).toEqual(fixture.sources.presets);
    const hn = src("hackernews-front-page", "hackernews", "front_page");
    expect(availablePresets([hn]).map((p) => p.name)).not.toContain("Hacker News");
    expect(availablePresets([hn])).toHaveLength(5);
    expect(availablePresets([])).toHaveLength(6);
  });

  it("add / disable / remove flow through the vault", async () => {
    const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc" });
    const f = fixture.sources;
    const a = await vault.addSource({ type: "hackernews", handle: "front_page" });
    expect(a.id).toBe(f.addFlow[0].expect.id);
    expect(a.name).toBe(f.addFlow[0].expect.name);
    const b = await vault.addSource({ type: "hackernews", handle: "front_page" });
    expect(b.id).toBe(f.addFlow[1].expect.id);
    expect((await vault.updateSource(a.id, { watch: "off" })).enabled).toBe(false);
    await vault.deleteSource(b.id);
    const left = await vault.listSources();
    expect(left.map((s) => s.id)).toEqual([a.id]);
    expect(left[0]?.enabled).toBe(false);
  });
});

describe("save to archive", () => {
  const entry = { title: "Flutter 4 released", url: "https://example.com/a?utm_source=x" };

  it("plans text with title and url and a source note", () => {
    expect(planSave(entry, null, "Site A")).toEqual({
      kind: "create",
      text: "Flutter 4 released\n\nhttps://example.com/a?utm_source=x",
      note: "From Site A",
    });
    expect(planSave({ title: "https://u", url: "https://u" }, null)).toEqual({
      kind: "create",
      text: "https://u",
    });
  });

  it("creates once, then reports the duplicate with the existing id", async () => {
    const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc" });
    const first = await saveNewsEntry(vault, entry, "Site A");
    expect(first.type).toBe("created");
    const again = await saveNewsEntry(vault, { ...entry, url: "https://example.com/a" });
    expect(again).toEqual({ type: "duplicate", id: first.id });
    expect(await vault.listItems()).toHaveLength(1);
  });
});
