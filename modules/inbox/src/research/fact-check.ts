import type { Llm, WebResult, WebSearch } from "@study/providers";
import { gatherEvidence, queriesIn, refsIn, sourcesBlock } from "./evidence";

export type FactCheckStage = "claims" | "searching" | "judging";
export type Verdict = "supported" | "contradicted" | "mixed" | "unverified";
export type Basis = "sources" | "modelKnowledge";

const VERDICTS: readonly Verdict[] = ["supported", "contradicted", "mixed", "unverified"];

export interface ClaimCheck {
  claim: string;
  verdict: Verdict;
  explanation: string;
  basis: Basis;
  /** Номери з `FactCheckReport.sources` (1-based). */
  sources: number[];
}

export interface FactCheckReport {
  checkedAt: Date;
  model: string;
  summary: string;
  claims: ClaimCheck[];
  sources: WebResult[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const asStr = (v: unknown) => (typeof v === "string" ? v : "");

export const ClaimCheck = {
  fromJson(j: Obj): ClaimCheck {
    const verdict = VERDICTS.find((v) => v === j.verdict) ?? "unverified";
    return {
      claim: asStr(j.claim),
      verdict,
      explanation: asStr(j.explanation),
      basis: j.basis === "modelKnowledge" ? "modelKnowledge" : "sources",
      sources: Array.isArray(j.sources)
        ? j.sources.filter((n): n is number => typeof n === "number").map((n) => Math.trunc(n))
        : [],
    };
  },
  toJson(c: ClaimCheck): Obj {
    return {
      claim: c.claim,
      verdict: c.verdict,
      explanation: c.explanation,
      basis: c.basis,
      sources: c.sources,
    };
  },
};

export const FactCheckReport = {
  toJson(r: FactCheckReport): Obj {
    return {
      schemaVersion: 1,
      checkedAt: r.checkedAt.toISOString(),
      model: r.model,
      summary: r.summary,
      claims: r.claims.map(ClaimCheck.toJson),
      sources: r.sources.map((s) => ({
        title: s.title,
        url: s.url,
        source: s.source,
        snippet: s.snippet,
        ...(s.publishedAt ? { publishedAt: s.publishedAt.toISOString() } : {}),
      })),
    };
  },
  fromJson(j: Obj): FactCheckReport {
    const checkedAt = new Date(asStr(j.checkedAt));
    return {
      checkedAt: Number.isNaN(checkedAt.getTime()) ? new Date(0) : checkedAt,
      model: asStr(j.model),
      summary: asStr(j.summary),
      claims: Array.isArray(j.claims) ? j.claims.filter(isObj).map(ClaimCheck.fromJson) : [],
      sources: Array.isArray(j.sources)
        ? j.sources.filter(isObj).map((s) => {
            const r: WebResult = {
              title: asStr(s.title),
              url: asStr(s.url),
              source: asStr(s.source),
              snippet: asStr(s.snippet),
            };
            const p = typeof s.publishedAt === "string" ? new Date(s.publishedAt) : undefined;
            if (p && !Number.isNaN(p.getTime())) r.publishedAt = p;
            return r;
          })
        : [],
    };
  },
};

const CLAIMS_SCHEMA = {
  type: "OBJECT",
  properties: {
    claims: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          claim: { type: "STRING" },
          query: { type: "STRING" },
          language: { type: "STRING" },
        },
        required: ["claim", "query", "language"],
      },
    },
  },
  required: ["claims"],
};

const JUDGE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    verdicts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          claim: { type: "INTEGER" },
          verdict: { type: "STRING", enum: [...VERDICTS] },
          basis: { type: "STRING", enum: ["sources", "modelKnowledge"] },
          explanation: { type: "STRING" },
          sources: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["claim", "verdict", "basis", "explanation", "sources"],
      },
    },
  },
  required: ["summary", "verdicts"],
};

const CLAIMS_SYSTEM = `Extract up to 5 specific, checkable factual claims from the text: numbers,
dates, names, events, technical statements. Skip opinions, advice and
obvious statements. If the text is itself one claim, return it. Keep each
claim self-contained and in the text's language. For each, write a short
keyword query to look it up on the web (Keenable, Wikipedia) and the ISO 639-1 language to
search in (the claim's language for local topics, "en" otherwise).`;

const JUDGE_SYSTEM = `You are a careful fact checker. For each numbered claim decide:
- supported: the numbered sources confirm it;
- contradicted: the sources say otherwise;
- mixed: partly right, or sources disagree;
- unverified: the sources do not cover it.
Base verdicts on the sources and cite their numbers. If no source covers a
claim but you are confident from general knowledge, you may give a verdict
with basis "modelKnowledge" and say so; otherwise use "unverified".
explanation: one or two sentences, in the claims' language.
summary: one sentence on the text as a whole.`;

export class FactChecker {
  static readonly maxClaims = 5;
  static readonly maxTextChars = 12_000;

  constructor(private readonly deps: { llm: Llm; searches: WebSearch[]; clock?: () => Date }) {}

  async check(text: string, onStage?: (stage: FactCheckStage) => void): Promise<FactCheckReport> {
    const { llm, searches } = this.deps;
    const clock = this.deps.clock ?? (() => new Date());
    const model = llm.model;

    onStage?.("claims");
    const extracted = await llm.generateJson({
      system: CLAIMS_SYSTEM,
      prompt: `Text:\n"""\n${text.slice(0, FactChecker.maxTextChars)}\n"""`,
      schema: CLAIMS_SCHEMA,
    });
    const used: { claim: string; raw: Obj }[] = [];
    if (Array.isArray(extracted.claims)) {
      for (const c of extracted.claims) {
        if (!isObj(c)) continue;
        const claim = asStr(c.claim).trim();
        if (claim === "") continue;
        used.push({ claim, raw: c });
      }
    }
    used.splice(FactChecker.maxClaims);
    if (used.length === 0) {
      return { checkedAt: clock(), model, summary: "", claims: [], sources: [] };
    }

    onStage?.("searching");
    // As in Dart: a claim with an empty query stays in the report (judged on model
    // knowledge / unverified) but is not searched for.
    const sources = await gatherEvidence(
      searches,
      queriesIn(
        used.map((c) => c.raw),
        FactChecker.maxClaims,
      ),
      { perQuery: 2, max: 15 },
    );

    onStage?.("judging");
    const judged = await llm.generateJson({
      system: JUDGE_SYSTEM,
      prompt:
        `Claims:\n${used.map((c, i) => `${i + 1}. ${c.claim}`).join("\n")}\n\n` +
        `Sources:\n${sources.length === 0 ? "(none found)\n" : sourcesBlock(sources)}`,
      schema: JUDGE_SCHEMA,
    });
    const verdicts = Array.isArray(judged.verdicts) ? judged.verdicts.filter(isObj) : [];
    const result: ClaimCheck[] = used.map((c, i) => {
      const v = verdicts.find((x) => x.claim === i + 1);
      if (!v)
        return {
          claim: c.claim,
          verdict: "unverified",
          explanation: "",
          basis: "sources",
          sources: [],
        };
      const verdict = VERDICTS.find((x) => x === v.verdict) ?? "unverified";
      const refs = refsIn(v.sources, sources.length);
      const basis: Basis =
        verdict === "unverified"
          ? "sources"
          : refs.length === 0
            ? "modelKnowledge"
            : v.basis === "modelKnowledge"
              ? "modelKnowledge"
              : "sources";
      return {
        claim: c.claim,
        verdict,
        explanation: asStr(v.explanation).trim(),
        basis,
        sources: refs,
      };
    });
    return {
      checkedAt: clock(),
      model,
      summary: asStr(judged.summary).trim(),
      claims: result,
      sources,
    };
  }
}
