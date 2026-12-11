import type { Llm, WebResult, WebSearch } from "@study/providers";
import {
  type ArchiveInput,
  archiveEntryOf,
  clipText,
  gatherEvidence,
  queriesIn,
  refsIn,
  sourcesBlock,
  stringsIn,
} from "./evidence";

export type ResearchStage = "planning" | "searching" | "writing";

export interface Finding {
  text: string;
  /** Номери з `sources` (1-based). */
  sources: number[];
  /** Номери з `archive` (1-based). */
  archive: number[];
}

export interface ResearchResult {
  question: string;
  known: string;
  findings: Finding[];
  gaps: string[];
  sources: WebResult[];
  archive: ArchiveInput[];
}

const PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    gaps: { type: "ARRAY", items: { type: "STRING" } },
    queries: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { query: { type: "STRING" }, language: { type: "STRING" } },
        required: ["query", "language"],
      },
    },
  },
  required: ["gaps", "queries"],
};

const ANSWER_SCHEMA = {
  type: "OBJECT",
  properties: {
    known: { type: "STRING" },
    findings: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          text: { type: "STRING" },
          sources: { type: "ARRAY", items: { type: "INTEGER" } },
          archive: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["text", "sources"],
      },
    },
    gaps: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["known", "findings", "gaps"],
};

const PLAN_SYSTEM = `You help extend a personal archive. Given a question and short notes on what
the archive already holds, list what is missing and write up to 3 search
queries for web search (Keenable, Wikipedia, Hacker News and Reddit) that would fill the gaps.
Queries are short keyword phrases. For each query give the ISO 639-1
language to search Wikipedia in: the question's language for local topics,
"en" otherwise.`;

const ANSWER_SYSTEM = `You extend a personal archive with new information. Use only the numbered
search results; never add facts that are not in them.
- known: 1-3 sentences on what the archive already covers ("" if nothing).
- findings: up to 6 points that are NEW compared to the archive, each with
  the numbers of the results that support it in "sources" and, if it
  extends an archive item, its number in "archive".
- gaps: what is still unanswered.
Answer in the language of the question. Be concise and specific.`;

export class Researcher {
  constructor(private readonly deps: { llm: Llm; searches: WebSearch[] }) {}

  static archiveBlock(archive: ArchiveInput[]): string {
    if (archive.length === 0) return "(nothing yet)\n";
    return archive
      .map((raw, i) => {
        const e = archiveEntryOf(raw);
        const ai = e.aiSummary?.trim() ?? "";
        const desc = clipText(ai !== "" ? ai : (e.preview ?? "").trim(), 500);
        return `[A${i + 1}] ${e.title ?? ""} — ${desc}\n`;
      })
      .join("");
  }

  async run(
    question: string,
    archive: ArchiveInput[],
    onStage?: (stage: ResearchStage) => void,
  ): Promise<ResearchResult> {
    const { llm, searches } = this.deps;
    onStage?.("planning");
    const plan = await llm.generateJson({
      system: PLAN_SYSTEM,
      prompt: `Question: ${question}\n\nArchive:\n${Researcher.archiveBlock(archive)}`,
      schema: PLAN_SCHEMA,
    });
    const planned = queriesIn(plan.queries);
    const queries = planned.length > 0 ? planned : [{ query: question, language: "en" }];
    const planGaps = stringsIn(plan.gaps);

    onStage?.("searching");
    const sources = await gatherEvidence(searches, queries);

    onStage?.("writing");
    if (sources.length === 0) {
      return { question, known: "", findings: [], gaps: planGaps, sources: [], archive };
    }
    const answer = await llm.generateJson({
      system: ANSWER_SYSTEM,
      prompt:
        `Question: ${question}\n\nArchive:\n${Researcher.archiveBlock(archive)}\n` +
        `Search results:\n${sourcesBlock(sources)}`,
      schema: ANSWER_SCHEMA,
    });
    const findings: Finding[] = [];
    if (Array.isArray(answer.findings)) {
      for (const f of answer.findings) {
        if (typeof f !== "object" || f === null || Array.isArray(f)) continue;
        const o = f as Record<string, unknown>;
        const text = typeof o.text === "string" ? o.text.trim() : "";
        if (text === "") continue;
        findings.push({
          text,
          sources: refsIn(o.sources, sources.length),
          archive: refsIn(o.archive, archive.length),
        });
      }
    }
    return {
      question,
      known: typeof answer.known === "string" ? answer.known.trim() : "",
      findings,
      gaps: stringsIn(answer.gaps),
      sources,
      archive,
    };
  }
}
