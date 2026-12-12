import type { FeedEntry, Llm } from "@study/providers";
import { refsIn } from "./evidence";

export const DIGEST_PERIODS = ["hours4", "day", "week", "month"] as const;
export type DigestPeriod = (typeof DIGEST_PERIODS)[number];

const HOUR_MS = 3_600_000;
/** Time windows of News: 4 hours, a day, a week, a month. */
export const PERIOD_SPAN_MS: Record<DigestPeriod, number> = {
  hours4: 4 * HOUR_MS,
  day: 24 * HOUR_MS,
  week: 7 * 24 * HOUR_MS,
  month: 30 * 24 * HOUR_MS,
};

export interface DigestPoint {
  text: string;
  /** 1-based indexes into `Digest.entryUrls`. */
  refs: number[];
}

export interface DigestSection {
  title: string;
  points: DigestPoint[];
}

export interface Digest {
  period: DigestPeriod;
  /** UTC ISO 8601. */
  generatedAt: string;
  headline: string;
  sections: DigestSection[];
  /** URLs of the entries the model saw, in prompt order. */
  entryUrls: string[];
}

/** Entries published within the period ending at `now` (undated entries excluded). */
export function withinPeriod(
  entries: FeedEntry[],
  period: DigestPeriod,
  now: Date = new Date(),
): FeedEntry[] {
  const span = PERIOD_SPAN_MS[period];
  return entries.filter((e) => {
    if (!e.publishedAt) return false;
    return now.getTime() - new Date(e.publishedAt).getTime() <= span;
  });
}

/** Most entries sent to the model in one digest. */
export const DIGEST_MAX_ENTRIES = 80;
const SUMMARY_MAX = 300;

const SYSTEM = `You write a news digest for one reader. From the numbered entries:
- group what matters into 2-6 themed sections;
- each point is one or two sentences of substance (what happened and why
  it matters), not a restated headline; merge duplicates from different
  sources into one point and cite all their numbers in refs;
- drop noise: ads, giveaways, low-value chatter, repeats;
- headline: one sentence on the most important thing in this period.
Write in the requested language.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    headline: { type: "STRING" },
    sections: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          points: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                text: { type: "STRING" },
                refs: { type: "ARRAY", items: { type: "INTEGER" } },
              },
              required: ["text", "refs"],
            },
          },
        },
        required: ["title", "points"],
      },
    },
  },
  required: ["headline", "sections"],
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Groups recent entries into themes and drops noise, in one request. */
export class Digester {
  constructor(private readonly deps: { llm: Llm; now?: () => Date }) {}

  /**
   * `entries` newest first. Entries outside the period are ignored; with none
   * left, returns null without calling the Llm.
   */
  async run(
    entries: FeedEntry[],
    period: DigestPeriod,
    opts: { sourceNames: Record<string, string>; language: string },
  ): Promise<Digest | null> {
    const now = (this.deps.now ?? (() => new Date()))();
    const used = withinPeriod(entries, period, now).slice(0, DIGEST_MAX_ENTRIES);
    if (used.length === 0) return null;

    let block = "";
    used.forEach((e, i) => {
      block += `[${i + 1}] ${e.title} (${opts.sourceNames[e.sourceId] ?? ""})\n`;
      const summary = e.summary ?? "";
      if (summary !== "") {
        block += `${summary.length > SUMMARY_MAX ? `${summary.slice(0, SUMMARY_MAX)}…` : summary}\n`;
      }
    });

    const out = await this.deps.llm.generateJson({
      system: SYSTEM,
      prompt: `Language: ${opts.language}\nPeriod: ${period}\n\nEntries:\n${block}`,
      schema: SCHEMA,
    });

    const sections: DigestSection[] = [];
    if (Array.isArray(out.sections)) {
      for (const s of out.sections) {
        if (!isRecord(s) || typeof s.title !== "string") continue;
        const points: DigestPoint[] = [];
        if (Array.isArray(s.points)) {
          for (const p of s.points) {
            if (!isRecord(p)) continue;
            const text = typeof p.text === "string" ? p.text.trim() : "";
            if (text === "") continue;
            points.push({ text, refs: refsIn(p.refs, used.length) });
          }
        }
        if (points.length > 0) sections.push({ title: s.title.trim(), points });
      }
    }
    return {
      period,
      generatedAt: now.toISOString(),
      headline: typeof out.headline === "string" ? out.headline.trim() : "",
      sections,
      entryUrls: used.map((e) => e.url),
    };
  }
}
