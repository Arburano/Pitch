import { MemoryCounterStore, RateLimiter } from "@study/core";
import { describe, expect, it } from "vitest";
import { type HttpRequest, response } from "./http";
import {
  HackerNewsSearch,
  KeenableSearch,
  parseRedditListing,
  parseWikipedia,
  RedditSearch,
  searchAll,
  WEB_SEARCH_LIMITS,
  WikipediaSearch,
} from "./web";

const limiter = () => new RateLimiter(WEB_SEARCH_LIMITS, new MemoryCounterStore());

const keenableBody = {
  query: "post-training quantization LLM",
  mode: "pro",
  results: [
    {
      title: "Quantization of Large Models with Weight Outliers and Sparsity",
      url: "https://arxiv.org/abs/2611.00286",
      description: "",
      snippet: "inference, it also incurs <b>quantization</b> error …",
      published_at: "2026-10-30T00:00:00Z",
      acquired_at: "2026-11-03T08:57:22Z",
    },
    { title: "no url" },
  ],
};

describe("keenable", () => {
  it("uses the keyed endpoint with X-API-Key and parses results", async () => {
    const sent: HttpRequest[] = [];
    const s = new KeenableSearch({
      http: {
        request: async (r) => {
          sent.push(r);
          return response(200, JSON.stringify(keenableBody));
        },
      },
      limiter: limiter(),
      apiKey: async () => "keen_test",
    });
    const results = await s.search("quantization", { limit: 3 });
    expect(sent[0]?.url).toBe("https://api.keenable.ai/v1/search");
    expect(sent[0]?.headers?.["X-API-Key"]).toBe("keen_test");
    expect(JSON.parse(String(sent[0]?.body))).toEqual({ query: "quantization", max_results: 3 });
    expect(results).toEqual([
      {
        title: "Quantization of Large Models with Weight Outliers and Sparsity",
        url: "https://arxiv.org/abs/2611.00286",
        source: "keenable",
        snippet: "inference, it also incurs quantization error …",
        publishedAt: new Date("2026-10-30T00:00:00Z"),
      },
    ]);
  });

  it("without a key goes to the public endpoint with the app title", async () => {
    const sent: HttpRequest[] = [];
    const s = new KeenableSearch({
      http: {
        request: async (r) => {
          sent.push(r);
          return response(200, '{"results":[]}');
        },
      },
      limiter: limiter(),
    });
    await s.search("x");
    expect(sent[0]?.url).toBe("https://api.keenable.ai/v1/search/public");
    expect(sent[0]?.headers?.["X-Keenable-Title"]).toBe("LifeOS Archive");
    expect(sent[0]?.headers?.["X-API-Key"]).toBeUndefined();
  });

  it("402 (free requests used up) waits for next month instead of paying", async () => {
    const s = new KeenableSearch({
      http: { request: async () => response(402, '{"error":"insufficient_credits"}') },
      limiter: limiter(),
      apiKey: async () => "keen_test",
      clock: () => new Date("2026-12-11T10:00:00Z"),
    });
    await expect(s.search("x")).rejects.toMatchObject({
      kind: "quota",
      retryAt: new Date("2027-01-01T00:00:00Z"),
    });
  });

  it("429 blocks the provider and 401 means a bad key", async () => {
    const l = limiter();
    const busy = new KeenableSearch({
      http: { request: async () => response(429, "{}") },
      limiter: l,
    });
    await expect(busy.search("x")).rejects.toMatchObject({ kind: "quota" });
    expect(l.tryAcquire("keenable")).not.toBeNull();
    const bad = new KeenableSearch({
      http: { request: async () => response(401, "{}") },
      limiter: limiter(),
      apiKey: async () => "keen_bad",
    });
    await expect(bad.search("x")).rejects.toMatchObject({ kind: "invalid_key" });
  });
});

describe("free sources", () => {
  it("wikipedia pages are sorted by search index", () => {
    expect(
      parseWikipedia({
        query: {
          pages: [
            { index: 2, title: "B", fullurl: "https://en.wikipedia.org/wiki/B", extract: " b " },
            { index: 1, title: "A", fullurl: "https://en.wikipedia.org/wiki/A", extract: "a" },
          ],
        },
      }).map((r) => [r.title, r.snippet]),
    ).toEqual([
      ["A", "a"],
      ["B", "b"],
    ]);
  });

  it("reddit listing keeps subreddit, score and text", () => {
    const [r] = parseRedditListing({
      data: {
        children: [
          {
            data: {
              title: "Blind auctions",
              permalink: "/r/gameshows/comments/1/x/",
              subreddit: "gameshows",
              score: 12,
              selftext: "How do they work?",
              created_utc: 1_765_000_000,
            },
          },
        ],
      },
    });
    expect(r?.url).toBe("https://www.reddit.com/r/gameshows/comments/1/x/");
    expect(r?.snippet).toBe("r/gameshows · 12 points · How do they work?");
  });

  it("searchAll merges providers, drops duplicates and keeps going after errors", async () => {
    const l = limiter();
    const http = {
      request: async (r: HttpRequest) => {
        if (r.url.includes("keenable")) return response(500, "");
        if (r.url.includes("algolia"))
          return response(
            200,
            JSON.stringify({
              hits: [
                {
                  title: "HN",
                  url: "https://a.example/",
                  points: 3,
                  created_at: "2026-01-01T00:00:00Z",
                },
                { title: "Dup", url: "https://a.example/" },
              ],
            }),
          );
        if (r.url.includes("wikipedia"))
          return response(200, JSON.stringify({ query: { pages: [] } }));
        return response(200, JSON.stringify({ data: { children: [] } }));
      },
    };
    const { results, errors } = await searchAll(
      [
        new KeenableSearch({ http, limiter: l }),
        new WikipediaSearch({ http, limiter: l }),
        new HackerNewsSearch({ http, limiter: l }),
        new RedditSearch({ http, limiter: l }),
      ],
      "auction",
    );
    expect(results.map((r) => r.title)).toEqual(["HN"]);
    expect(errors.map((e) => [e.source, e.error.kind])).toEqual([["keenable", "network"]]);
  });
});
