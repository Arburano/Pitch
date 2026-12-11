import { readFileSync } from "node:fs";
import {
  BadResponse,
  type Llm,
  NetworkError,
  QuotaExceeded,
  type WebResult,
  type WebSearch,
} from "@study/providers";
import { describe, expect, it } from "vitest";
import { gatherEvidence, queriesIn, refsIn, sourcesBlock } from "./evidence";
import { ClaimCheck, FactChecker, FactCheckReport } from "./fact-check";
import { Researcher } from "./research";

// biome-ignore lint/suspicious/noExplicitAny: fixture JSON is untyped
type Case = Record<string, any>;
const fixture = JSON.parse(
  readFileSync(new URL("../../../../docs/port/fixtures/research.json", import.meta.url), "utf8"),
) as { cases: Case[] };
const byId = (id: string): Case => {
  const c = fixture.cases.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};

class FakeLlm implements Llm {
  readonly model = "fake";
  readonly prompts: string[] = [];
  constructor(private readonly answers: Record<string, unknown>[]) {}
  async generateJson(req: { prompt: string }) {
    this.prompts.push(req.prompt);
    const a = this.answers.shift();
    if (!a) throw new Error("no more answers");
    return a;
  }
}

/** Search that answers `<q>` with one result (or `[]`), recording `lang:query`. */
class EchoSearch implements WebSearch {
  readonly id = "fake";
  readonly calls: string[] = [];
  constructor(private readonly empty = false) {}
  async search(q: string, o: { language?: string } = {}): Promise<WebResult[]> {
    this.calls.push(`${o.language}:${q}`);
    if (this.empty) return [];
    return [
      { title: `About ${q}`, url: `https://w/${q}`, source: "wikipedia", snippet: `Facts on ${q}` },
    ];
  }
}

const mapped = (c: Case): { searches: (WebSearch & { log: string[] })[] } => {
  const log: string[] = [];
  const searches = (c.input.searches as string[]).map((id) => ({
    id,
    log,
    async search(q: string) {
      log.push(`${id}|${q}`);
      const r = c.input.responses[`${id}|${q}`];
      if (r && !Array.isArray(r))
        throw r.throw === "NetworkError" ? new NetworkError("n") : new BadResponse("b");
      return (r ?? []).map((x: { title: string; url: string }) => ({
        ...x,
        source: id,
        snippet: "",
      }));
    },
  }));
  return { searches };
};

describe("refs / queries / blocks", () => {
  it.each(["refs-valid-only", "refs-mixed-junk", "refs-not-list", "refs-fraction-truncated"])(
    "%s",
    (id) => {
      const c = byId(id);
      expect(refsIn(c.input.v, c.input.length)).toEqual(c.expected);
    },
  );
  it.each(["queries-normalize-and-filter", "queries-not-list"])("%s", (id) => {
    const c = byId(id);
    expect(queriesIn(c.input.v, c.input.max)).toEqual(c.expected);
  });
  it("sources-block-format", () => {
    const c = byId("sources-block-format");
    expect(sourcesBlock(c.input)).toBe(c.expected);
  });
  it.each([
    "archive-block-empty",
    "archive-block-ai-summary",
    "archive-block-preview-fallback-no-title",
  ])("%s", (id) => {
    const c = byId(id);
    expect(Researcher.archiveBlock(c.input)).toBe(c.expected);
  });
  it("archive-block-clip-500", () => {
    const out = Researcher.archiveBlock([{ title: "T", aiSummary: "x".repeat(600), preview: "" }]);
    expect(out).toBe(`[A1] T — ${"x".repeat(500)}…\n`);
  });
});

describe("gatherEvidence", () => {
  const ids = fixture.cases.filter((c) => c.fn === "gatherEvidence").map((c) => c.id as string);
  it.each(ids)("%s", async (id) => {
    const c = byId(id);
    const { searches } = mapped(c);
    const run = gatherEvidence(searches, c.input.queries, {
      perQuery: c.input.perQuery,
      max: c.input.max,
    });
    if (c.expectedError) {
      await expect(run).rejects.toThrow("No connection to search sources");
      await expect(run).rejects.toBeInstanceOf(NetworkError);
      return;
    }
    expect((await run).map((r) => r.url)).toEqual(c.expected);
    if (c.expectedCallOrder) {
      expect(searches[0]?.log).toEqual(c.expectedCallOrder);
    }
  });
});

describe("Researcher", () => {
  it("research-full-run", async () => {
    const c = byId("research-full-run");
    const llm = new FakeLlm(c.input.llmAnswers);
    const search = new EchoSearch();
    const stages: string[] = [];
    const r = await new Researcher({ llm, searches: [search] }).run(
      c.input.question,
      c.input.archive,
      (s) => stages.push(s),
    );
    expect(search.calls).toEqual(c.expected.searchCalls);
    expect(llm.prompts[0]).toContain(c.expected.promptFirstContains[0]);
    expect(llm.prompts.at(-1)).toContain(c.expected.promptLastContains[0]);
    expect(stages).toEqual(c.expected.stages);
    expect(r.known).toBe(c.expected.known);
    expect(r.findings).toEqual(c.expected.findings);
    expect(r.gaps).toEqual(c.expected.gaps);
  });
  it("research-empty-queries-fallback", async () => {
    const c = byId("research-empty-queries-fallback");
    const llm = new FakeLlm(c.input.llmAnswers);
    const search = new EchoSearch(true);
    const r = await new Researcher({ llm, searches: [search] }).run("Q?", []);
    expect(search.calls).toEqual(c.expected.searchCalls);
    expect(llm.prompts).toHaveLength(c.expected.llmCalls);
    expect(r).toMatchObject({ known: "", findings: [], gaps: ["g1"], sources: [], archive: [] });
  });
});

describe("FactChecker", () => {
  const clock = () => new Date("2026-12-06T00:00:00.000Z");
  it("fact-check-full-run", async () => {
    const c = byId("fact-check-full-run");
    const llm = new FakeLlm(c.input.llmAnswers);
    const r = await new FactChecker({ llm, searches: [new EchoSearch()], clock }).check(
      c.input.text,
    );
    expect(r.model).toBe("fake");
    expect(r.checkedAt.toISOString()).toBe(c.expected.checkedAt);
    expect(r.summary).toBe(c.expected.summary);
    expect(r.claims).toEqual(c.expected.claims);
    expect(r.sources.map((s) => s.url)).toEqual(c.expected.sourceUrls);
  });
  it("fact-check-no-claims", async () => {
    const c = byId("fact-check-no-claims");
    const llm = new FakeLlm(c.input.llmAnswers);
    const r = await new FactChecker({ llm, searches: [new EchoSearch()], clock }).check(
      "I like it.",
    );
    expect(r).toMatchObject({ model: "fake", summary: "", claims: [], sources: [] });
    expect(llm.prompts).toHaveLength(1);
  });
  it("fact-check-claims-cap-5", async () => {
    const c = byId("fact-check-claims-cap-5");
    const llm = new FakeLlm(c.input.llmAnswers);
    const search = new EchoSearch();
    const r = await new FactChecker({ llm, searches: [search] }).check("t");
    expect(r.claims).toHaveLength(5);
    expect(search.calls).toHaveLength(5);
    for (const line of c.expected.judgePromptClaimLines) expect(llm.prompts[1]).toContain(line);
    expect(llm.prompts[1]).not.toContain("6. c6");
    expect(llm.prompts).toHaveLength(2);
  });
  it("fact-check-empty-claim-text-dropped", async () => {
    const c = byId("fact-check-empty-claim-text-dropped");
    const llm = new FakeLlm(c.input.llmAnswers);
    const r = await new FactChecker({ llm, searches: [new EchoSearch()] }).check("t");
    expect(r.claims).toHaveLength(0);
    expect(r.summary).toBe("");
    expect(llm.prompts).toHaveLength(1);
  });
  it.each([
    "fact-check-judge-no-sources-is-model-knowledge",
    "fact-check-verdict-unknown-and-basis-defaults",
  ])("%s", async (id) => {
    const c = byId(id);
    const llm = new FakeLlm(c.input.llmAnswers);
    const r = await new FactChecker({ llm, searches: [new EchoSearch(true)] }).check("t");
    expect(r.claims).toEqual(c.expected.claims);
    for (const s of c.expected.judgePromptContains ?? []) expect(llm.prompts[1]).toContain(s);
  });
  it("truncates text to 12000 chars", async () => {
    const llm = new FakeLlm([{ claims: [] }]);
    await new FactChecker({ llm, searches: [] }).check("a".repeat(13000));
    expect(llm.prompts[0]).toContain("a".repeat(12000));
    expect(llm.prompts[0]).not.toContain("a".repeat(12001));
  });
  it("claim-check-from-json-defaults", () => {
    const c = byId("claim-check-from-json-defaults");
    expect(ClaimCheck.fromJson(c.input)).toEqual(c.expected);
  });
  it("fact-check-report-roundtrip", () => {
    const c = byId("fact-check-report-roundtrip");
    const report = FactCheckReport.fromJson(c.input);
    const j = FactCheckReport.toJson(report);
    expect(j.schemaVersion).toBe(c.expected.toJsonSchemaVersion);
    expect(j.checkedAt).toBe(c.expected.checkedAt);
    expect(report.claims[0]?.explanation).toBe(c.expected.claimExplanation);
    expect(report.sources[0]?.title).toBe(c.expected.firstSourceTitle);
    expect(j).toEqual({ schemaVersion: 1, ...c.input });
  });

  it("same query twice yields each source once", async () => {
    const llm = new FakeLlm([
      {
        claims: [
          { claim: "c1", query: "same", language: "en" },
          { claim: "c2", query: "same", language: "en" },
        ],
      },
      { summary: "", verdicts: [] },
    ]);
    const r = await new FactChecker({ llm, searches: [new EchoSearch()] }).check("t");
    expect(r.sources.map((s) => s.url)).toEqual(["https://w/same"]);
  });

  it("uses perQuery 2 and max 15", async () => {
    const limits: (number | undefined)[] = [];
    const search: WebSearch = {
      id: "many",
      async search(q, o) {
        limits.push(o?.limit);
        return Array.from({ length: 5 }, (_, i) => ({
          title: `t${i}`,
          url: `u-${q}-${i}`,
          source: "many",
          snippet: "",
        }));
      },
    };
    const claims = Array.from({ length: 5 }, (_, i) => ({
      claim: `c${i}`,
      query: `q${i}`,
      language: "en",
    }));
    const llm = new FakeLlm([{ claims }, { summary: "", verdicts: [] }]);
    const r = await new FactChecker({ llm, searches: [search] }).check("t");
    expect(limits).toEqual([2, 2, 2, 2, 2]);
    expect(r.sources).toHaveLength(10);
  });

  it("keeps a claim with an empty query but does not search for it", async () => {
    const llm = new FakeLlm([
      { claims: [{ claim: "c1", query: "", language: "en" }] },
      { summary: "", verdicts: [] },
    ]);
    const search = new EchoSearch();
    const r = await new FactChecker({ llm, searches: [search] }).check("t");
    expect(search.calls).toEqual([]);
    expect(r.claims).toHaveLength(1);
  });

  it("propagates LLM QuotaExceeded", async () => {
    const llm: Llm = {
      model: "fake",
      async generateJson() {
        throw new QuotaExceeded("q", new Date(0));
      },
    };
    await expect(new FactChecker({ llm, searches: [] }).check("t")).rejects.toBeInstanceOf(
      QuotaExceeded,
    );
    await expect(new Researcher({ llm, searches: [] }).run("q", [])).rejects.toBeInstanceOf(
      QuotaExceeded,
    );
  });
});

describe("search errors and stages", () => {
  it("skips QuotaExceeded from a search provider", async () => {
    const bad: WebSearch = {
      id: "bad",
      async search() {
        throw new QuotaExceeded("q", new Date(0));
      },
    };
    const llm = new FakeLlm([
      { gaps: [], queries: [{ query: "x", language: "en" }] },
      { known: "", findings: [], gaps: [] },
    ]);
    const r = await new Researcher({ llm, searches: [bad, new EchoSearch()] }).run("q", []);
    expect(r.sources).toHaveLength(1);
  });
  it("emits writing stage even with no sources", async () => {
    const llm = new FakeLlm([{ gaps: [], queries: [] }]);
    const stages: string[] = [];
    await new Researcher({ llm, searches: [new EchoSearch(true)] }).run("q", [], (s) =>
      stages.push(s),
    );
    expect(stages).toEqual(["planning", "searching", "writing"]);
  });
});
