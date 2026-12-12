import { readFileSync } from "node:fs";
import type { FeedEntry, Llm } from "@study/providers";
import { describe, expect, it } from "vitest";
import { Digester, type DigestPeriod, withinPeriod } from "./digest";
import { refsIn } from "./evidence";

// biome-ignore lint/suspicious/noExplicitAny: fixture JSON is untyped
type Case = Record<string, any>;
const read = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../../docs/port/fixtures/${name}.json`, import.meta.url), "utf8"),
  );
const news = read("ui-news").digest as Case;
const feeds = read("feeds") as { cases: Case[] };

class FakeLlm implements Llm {
  readonly model = "fake";
  calls = 0;
  prompt = "";
  constructor(private readonly answer: Record<string, unknown>) {}
  async generateJson(req: { prompt: string }) {
    this.calls++;
    this.prompt = req.prompt;
    return this.answer;
  }
}

const toEntries = (raw: Case[]): FeedEntry[] =>
  raw.map((e) => ({
    sourceId: e.sourceId,
    title: e.title,
    url: e.url,
    summary: e.summary ?? "",
    publishedAt: e.publishedAt ? new Date(e.publishedAt) : undefined,
  }));

describe("Digester parity (ui-news.json)", () => {
  for (const c of news.parse as Case[]) {
    it(c.name, async () => {
      const llm = new FakeLlm(c.llmOutput);
      const d = new Digester({ llm, now: () => new Date(c.clock) });
      const out = await d.run(toEntries(c.entries), c.period, {
        sourceNames: c.sourceNames,
        language: c.language,
      });
      expect(out).toEqual(c.expectDigest);
      if (c.expectPromptExact) expect(llm.prompt).toBe(c.expectPromptExact);
      for (const s of c.expectPromptContains ?? []) expect(llm.prompt).toContain(s);
    });
  }

  for (const c of news.refsIn as Case[]) {
    it(`refsIn: ${c.name}`, () => {
      expect(refsIn(c.input, c.length)).toEqual(c.expect);
    });
  }
});

describe("Digester parity (feeds.json)", () => {
  it("digest_consumes_feed_entries", async () => {
    const c = feeds.cases.find((x) => x.id === "digest_consumes_feed_entries") as Case;
    const llm = new FakeLlm(c.input.llmMock);
    const d = new Digester({ llm, now: () => new Date("2026-12-06T12:00:00Z") });
    const out = await d.run(toEntries(c.input.entries), c.input.period, {
      sourceNames: c.input.sourceNames,
      language: c.input.language,
    });
    for (const s of c.expected.promptContains) expect(llm.prompt).toContain(s);
    expect(out?.headline).toBe(c.expected.headline);
    expect(out?.sections).toEqual(c.expected.sections);
    expect(out?.entryUrls).toEqual(c.expected.entryUrls);
  });
});

describe("period windows and limits", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const ago = (ms: number): FeedEntry => ({
    sourceId: "a",
    title: "t",
    url: `u${ms}`,
    summary: "",
    publishedAt: new Date(now.getTime() - ms),
  });
  const H = 3_600_000;

  it("includes entries exactly at the span and excludes older or undated", () => {
    const undated: FeedEntry = { sourceId: "a", title: "t", url: "x", summary: "" };
    const spans: [DigestPeriod, number][] = [
      ["hours4", 4 * H],
      ["day", 24 * H],
      ["week", 168 * H],
      ["month", 720 * H],
    ];
    for (const [p, span] of spans) {
      const got = withinPeriod([ago(span), ago(span + 1), undated], p, now);
      expect(got.map((e) => e.url)).toEqual([`u${span}`]);
    }
  });

  it("returns null without calling the Llm when the period is empty", async () => {
    const llm = new FakeLlm({ headline: "x", sections: [] });
    const out = await new Digester({ llm, now: () => now }).run([ago(5 * H)], "hours4", {
      sourceNames: {},
      language: "en",
    });
    expect(out).toBeNull();
    expect(llm.calls).toBe(0);
  });

  it("caps entries at 80 and truncates summaries to 300 chars", async () => {
    const entries = Array.from({ length: 90 }, (_, i) => ({
      ...ago(1000 + i),
      url: `u${i}`,
      summary: "s".repeat(301),
    }));
    const llm = new FakeLlm({ headline: "", sections: [] });
    const out = await new Digester({ llm, now: () => now }).run(entries, "day", {
      sourceNames: {},
      language: "en",
    });
    expect(out?.entryUrls).toHaveLength(80);
    expect(llm.prompt).toContain(`${"s".repeat(300)}…\n`);
    expect(llm.prompt).not.toContain("[81]");
  });
});
