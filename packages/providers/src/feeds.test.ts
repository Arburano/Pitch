import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { MemoryCounterStore, RateLimiter } from "@study/core";
import { describe, expect, it } from "vitest";
import { BadResponse, NetworkError, QuotaExceeded } from "./errors";
import {
  discoverFeed,
  type FeedEntry,
  feedEntryFromJson,
  feedEntryId,
  feedEntryToJson,
  feedLimits,
  HttpFeedReader,
  looksLikeHtml,
  parseFeedDate,
  parseTelegram,
  parseXmlFeed,
} from "./feeds";
import { type HttpRequest, response } from "./http";

interface Case {
  id: string;
  fn: string;
  input?: Record<string, string>;
  expected?: Record<string, string>[] | string;
  cases?: { input: { body: string }; looksLikeHtml: boolean }[];
  discoverFeed?: { page: string; html: string; expected: string };
}
const fixtures = JSON.parse(
  readFileSync(new URL("../../../docs/port/fixtures/feeds.json", import.meta.url), "utf8"),
) as { cases: Case[] };
const byId = (id: string) => fixtures.cases.find((c) => c.id === id) as Case;

const json = (e: FeedEntry) => feedEntryToJson(e);
const limiter = () => new RateLimiter(feedLimits, new MemoryCounterStore());

describe("feeds fixtures", () => {
  for (const id of [
    "rss_basic_rfc822_cdata_media",
    "rss_bom_content_encoded_empty_description",
    "atom_youtube_channel",
  ]) {
    it(id, () => {
      const c = byId(id);
      const input = c.input as { body: string; sourceId: string };
      expect(parseXmlFeed(input.body, input.sourceId).map(json)).toEqual(c.expected);
    });
  }

  it("telegram_preview_newest_first", () => {
    const c = byId("telegram_preview_newest_first");
    const i = c.input as { html: string; channel: string; sourceId: string };
    expect(parseTelegram(i.html, i.channel, i.sourceId).map(json)).toEqual(c.expected);
  });

  it("html_detection_and_site_feed_discovery", () => {
    const c = byId("html_detection_and_site_feed_discovery");
    for (const k of c.cases ?? []) expect(looksLikeHtml(k.input.body)).toBe(k.looksLikeHtml);
    const d = c.discoverFeed as NonNullable<Case["discoverFeed"]>;
    expect(discoverFeed(d.html, d.page)).toBe(d.expected);
    expect(discoverFeed("<html><link rel='stylesheet' href='/a.css'></html>", d.page)).toBeNull();
  });
  // digest_consumes_feed_entries and news_merge_*: Digester and NewsNotifier.merge are out of scope.
});

describe("entries", () => {
  it("id is the first 16 hex of SHA-1 of the UTF-8 url", () => {
    for (const url of [
      "https://example.com/flutter-4",
      "https://x.ua/новина?a=1",
      "",
      "a".repeat(200),
    ])
      expect(feedEntryId({ url })).toBe(
        createHash("sha1").update(url, "utf8").digest("hex").slice(0, 16),
      );
  });

  it("json round-trip skips empty summary and parses dates", () => {
    const e = feedEntryFromJson({
      sourceId: "s",
      title: "t",
      url: "u",
      publishedAt: "2026-12-06T12:00:00Z",
    });
    expect(e.summary).toBe("");
    expect(feedEntryToJson(e)).toEqual({
      sourceId: "s",
      title: "t",
      url: "u",
      publishedAt: "2026-12-06T12:00:00.000Z",
    });
    expect(() => feedEntryFromJson({ title: "t", url: "u" })).toThrow(TypeError);
  });

  it("parses RFC 822 and ISO dates", () => {
    expect(parseFeedDate("Sat, 05 Dec 2026 18:30:00 -0130")?.toISOString()).toBe(
      "2026-12-05T20:00:00.000Z",
    );
    expect(parseFeedDate("2026-12-04T15:00:00+02:00")?.toISOString()).toBe(
      "2026-12-04T13:00:00.000Z",
    );
    expect(parseFeedDate("garbage")).toBeUndefined();
  });

  it("rejects non-feed XML", () => {
    expect(() => parseXmlFeed("<html><body/></html>", "s")).toThrow(BadResponse);
    expect(() => parseXmlFeed("", "s")).toThrow(BadResponse);
  });
});

describe("xml edge cases", () => {
  const wrap = (item: string) => `<rss><channel><item>${item}</item></channel></rss>`;

  it("malformed attributes finish fast", () => {
    const t0 = performance.now();
    try {
      parseXmlFeed(`<rss><item><title ${'a="b" '.repeat(200)}`, "s");
    } catch (e) {
      expect(e).toBeInstanceOf(BadResponse);
    }
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it("decodes XML entities once in titles", () => {
    const [e] = parseXmlFeed(wrap("<title>AT&amp;amp;T</title><link>https://e.com/1</link>"), "s");
    expect(e?.title).toBe("AT&amp;T");
  });

  it("mixes CDATA with text", () => {
    const [e] = parseXmlFeed(
      wrap("<title>A <![CDATA[& B]]> C</title><link>https://e.com/1</link>"),
      "s",
    );
    expect(e?.title).toBe("A & B C");
  });

  it("supports custom namespace prefixes", () => {
    const xml = `<a:feed xmlns:a="http://www.w3.org/2005/Atom"><a:entry><a:title>T</a:title><a:link rel="alternate" href="https://e.com/x"/><a:updated>2026-12-04T15:00:00Z</a:updated></a:entry></a:feed>`;
    expect(parseXmlFeed(xml, "s").map(json)).toEqual([
      {
        sourceId: "s",
        title: "T",
        url: "https://e.com/x",
        publishedAt: "2026-12-04T15:00:00.000Z",
      },
    ]);
  });
});

const RSS = `<rss><channel><item><title>A</title><link>https://e.com/a</link></item></channel></rss>`;

function reader(handler: (r: HttpRequest) => ReturnType<typeof response>, l = limiter()) {
  const sent: HttpRequest[] = [];
  const r = new HttpFeedReader(l, {
    request: async (req) => {
      sent.push(req);
      return handler(req);
    },
  });
  return { r, sent, l };
}

describe("HttpFeedReader", () => {
  it("adds https to a bare rss handle and follows discovered feed from HTML", async () => {
    const { r, sent } = reader((req) =>
      req.url === "https://dou.ua/lenta"
        ? response(
            200,
            '<html><link rel="alternate" type="application/rss+xml" href="/feed/"></html>',
          )
        : response(200, RSS),
    );
    const out = await r.read({ id: "s", type: "site", handle: "dou.ua/lenta" });
    expect(sent.map((s) => s.url)).toEqual(["https://dou.ua/lenta", "https://dou.ua/feed/"]);
    expect(out.map((e) => e.url)).toEqual(["https://e.com/a"]);
  });

  it("html without a feed is BadResponse", async () => {
    const { r } = reader(() => response(200, "<html></html>"));
    await expect(r.read({ id: "s", type: "rss", handle: "https://x.com" })).rejects.toThrow(
      "No RSS or Atom feed found on this page",
    );
  });

  it("youtube channel id builds the feed url", async () => {
    const { r, sent } = reader(() => response(200, RSS));
    await r.read({ id: "s", type: "youtube_channel", handle: "UC123" });
    expect(sent[0]?.url).toBe("https://www.youtube.com/feeds/videos.xml?channel_id=UC123");
    expect(sent[0]?.headers?.Accept).toContain("application/rss+xml");
  });

  it("subreddit falls back to top.json on BadResponse", async () => {
    const listing = {
      data: {
        children: [
          {
            data: {
              title: "T",
              permalink: "/r/x/1",
              subreddit: "x",
              score: 5,
              created_utc: 1780000000,
            },
          },
        ],
      },
    };
    const { r, sent } = reader((req) =>
      req.url.includes(".rss") ? response(403, "") : response(200, JSON.stringify(listing)),
    );
    const out = await r.read({ id: "s", type: "subreddit", handle: "https://www.reddit.com/r/x/" });
    expect(sent.map((s) => s.url)).toEqual([
      "https://www.reddit.com/r/x/top/.rss?t=day",
      "https://www.reddit.com/r/x/top.json?t=day&limit=25&raw_json=1",
    ]);
    expect(out[0]).toMatchObject({ title: "T", url: "https://www.reddit.com/r/x/1" });
  });

  it("hackernews skips hits without a title", async () => {
    const { r, sent } = reader(() =>
      response(
        200,
        JSON.stringify({
          hits: [{ title: "Hi", url: "https://h.com", objectID: "1" }, { objectID: "2" }],
        }),
      ),
    );
    const out = await r.read({ id: "s", type: "hackernews", handle: "" });
    expect(sent[0]?.url).toContain("tags=front_page&hitsPerPage=30");
    expect(out.map((e) => e.title)).toEqual(["Hi"]);
  });

  it("tg_channel strips url and @", async () => {
    const { r, sent } = reader(() => response(200, "<html></html>"));
    await r.read({ id: "s", type: "tg_channel", handle: "https://t.me/s/@chan" });
    expect(sent[0]?.url).toBe("https://t.me/s/chan");
  });

  it("unsupported type", async () => {
    const { r } = reader(() => response(200, ""));
    await expect(r.read({ id: "s", type: "instagram", handle: "x" })).rejects.toThrow(
      "instagram is not readable without Trawl",
    );
  });

  it("maps 429, 5xx, other statuses", async () => {
    const t = { id: "s", type: "rss", handle: "https://x.com/f" };
    const a = reader(() => response(429, ""));
    await expect(a.r.read(t)).rejects.toBeInstanceOf(QuotaExceeded);
    await expect(a.r.read(t)).rejects.toBeInstanceOf(QuotaExceeded); // blocked, no network
    expect(a.sent).toHaveLength(1);
    await expect(reader(() => response(503, "")).r.read(t)).rejects.toBeInstanceOf(NetworkError);
    await expect(reader(() => response(404, "")).r.read(t)).rejects.toThrow("HTTP 404");
  });

  it("exhausted budget raises QuotaExceeded without network", async () => {
    const l = new RateLimiter(
      { ...feedLimits, feeds: { perMinute: 0, perDay: 0 } },
      new MemoryCounterStore(),
    );
    const { r, sent } = reader(() => response(200, RSS), l);
    await expect(r.read({ id: "s", type: "rss", handle: "https://x.com" })).rejects.toBeInstanceOf(
      QuotaExceeded,
    );
    expect(sent).toHaveLength(0);
  });
});
