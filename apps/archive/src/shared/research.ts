import type { Icon } from "@phosphor-icons/react";
import { CheckCircle, CircleHalf, Question, XCircle } from "@phosphor-icons/react";
import {
  type ClaimCheck,
  FactChecker,
  FactCheckReport,
  type FactCheckStage,
  passagesFor,
  Researcher,
  type ResearchResult,
  type ResearchStage,
  refsIn,
  type Verdict,
} from "@study/inbox";
import {
  HackerNewsSearch,
  InvalidKey,
  KeenableSearch,
  type Llm,
  MissingKey,
  NetworkError,
  QuotaExceeded,
  RedditSearch,
  type WebResult,
  type WebSearch,
  WikipediaSearch,
} from "@study/providers";
import type { ItemEntry, Project, Vault } from "@study/vault";
import { useCallback, useRef, useState } from "react";
import type { MessageKey } from "../i18n";
import type { ArchivePlatform } from "../platform";
import { inPrivateTopic, makeLlm, type Prefs, PrivateItem, researchLimiter } from "./processing";

// ───────────────────────────────────────────────────────────── errors

/** Чому AI-дія не вийшла — ті самі причини, що й у `ProcessSummary`. */
export type AiProblem =
  | { kind: "needs_key" }
  | { kind: "key_rejected"; message: string }
  | { kind: "waiting_quota"; until: Date }
  | { kind: "offline"; message: string }
  | { kind: "private" }
  | { kind: "error"; message: string };

export function aiProblem(e: unknown): AiProblem {
  if (e instanceof PrivateItem) return { kind: "private" };
  if (e instanceof MissingKey) return { kind: "needs_key" };
  if (e instanceof InvalidKey) return { kind: "key_rejected", message: e.message };
  if (e instanceof QuotaExceeded) return { kind: "waiting_quota", until: e.retryAt };
  if (e instanceof NetworkError) return { kind: "offline", message: e.message };
  return { kind: "error", message: e instanceof Error ? e.message : String(e) };
}

/** Ключ рядка й параметри для повідомлення про проблему. */
export function problemText(
  p: AiProblem,
  locale: string,
): { key: MessageKey; params?: Record<string, string> } {
  switch (p.kind) {
    case "needs_key":
      return { key: "ai.needsKey" };
    case "key_rejected":
      return { key: "ai.keyRejected", params: { message: p.message } };
    case "waiting_quota":
      return {
        key: "ai.quota",
        params: {
          time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
            p.until,
          ),
        },
      };
    case "offline":
      return { key: "ai.offline", params: { message: p.message } };
    case "private":
      return { key: "item.private" };
    case "error":
      return { key: "ai.failed", params: { message: p.message } };
  }
}

// ───────────────────────────────────────────────────────────── deps

export interface ResearchDeps {
  llm: Llm;
  searches: WebSearch[];
}

/**
 * Gemini + веб-пошуки з ключів платформи й спільного лімітера. У браузері (mock) — підставні
 * відповіді без ключів. Без ключа Gemini — `MissingKey`; ключ Keenable необов'язковий (публічна адреса).
 */
export async function researchDeps(p: ArchivePlatform, prefs: Prefs): Promise<ResearchDeps> {
  if (p.mock) return mockResearchDeps();
  if (!(await p.secrets.get("gemini.key"))) throw new MissingKey("Gemini key is not set");
  const limiter = researchLimiter();
  const d = { http: p.http, limiter };
  return {
    llm: makeLlm(p, prefs, limiter),
    searches: [
      new KeenableSearch({ ...d, apiKey: () => p.secrets.get("keenable.key") }),
      new WikipediaSearch(d),
      new HackerNewsSearch(d),
      new RedditSearch(d),
    ],
  };
}

/** Записи, які можна відправити в AI: без закритих (local-only) тем. */
export function openEntries(entries: ItemEntry[], projects: readonly Project[]): ItemEntry[] {
  return entries.filter((e) => !inPrivateTopic(e.item.projectIds, projects));
}

// ───────────────────────────────────────────────────────────── ask

export interface AskPassage {
  id: string;
  title: string;
  text: string;
}

export interface AskResult {
  question: string;
  passages: AskPassage[];
  /** Відповідь моделі з маркерами `[n]`; порожня, якщо уривків немає. */
  answer: string;
}

export type AskStage = "reading" | "answering";

const ASK_SCHEMA = {
  type: "OBJECT",
  properties: { answer: { type: "STRING" } },
  required: ["answer"],
};

// Dart-версія показувала лише уривки; промпт відповіді написано заново для порту.
const ASK_SYSTEM = `You answer questions about a personal archive. Use only the numbered passages;
never add facts that are not in them. Cite the passages that support each statement as [n].
If the passages do not answer the question, say so in one sentence.
Answer in the language of the question. Be concise.`;

/** Уривки з архіву (без закритих тем), потім відповідь Gemini лише за ними. */
export async function askArchive(
  llm: Llm,
  question: string,
  entries: ItemEntry[],
  projects: readonly Project[],
  onStage?: (s: AskStage) => void,
): Promise<AskResult> {
  onStage?.("reading");
  const found = passagesFor(openEntries(entries, projects), question);
  const passages = found.map((p) => ({
    id: p.entry.item.id,
    title: p.entry.title ?? "",
    text: p.text,
  }));
  if (passages.length === 0) return { question, passages, answer: "" };
  onStage?.("answering");
  const out = await llm.generateJson({
    system: ASK_SYSTEM,
    prompt:
      `Question: ${question}\n\nPassages:\n` +
      passages.map((p, i) => `[${i + 1}] ${p.title}\n${p.text}\n`).join("\n"),
    schema: ASK_SCHEMA,
  });
  const answer = typeof out.answer === "string" ? out.answer.trim() : "";
  return { question, passages, answer };
}

/** Розбиває відповідь на текст і посилання `[n]`; номери поза `1..count` лишаються текстом. */
export type AnswerPart = { text: string } | { ref: number };
export function answerParts(answer: string, count: number): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const m of answer.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    if (refsIn([n], count).length === 0) continue;
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: answer.slice(last, at) });
    parts.push({ ref: n });
    last = at + m[0].length;
  }
  if (last < answer.length) parts.push({ text: answer.slice(last) });
  return parts;
}

// ───────────────────────────────────────────────────────────── research

/** Дошук: запис із закритих тем у запити до LLM не потрапляє. */
export async function runResearch(
  deps: ResearchDeps,
  question: string,
  entries: ItemEntry[],
  projects: readonly Project[],
  onStage?: (s: ResearchStage) => void,
): Promise<ResearchResult> {
  const archive = passagesFor(openEntries(entries, projects), question).map((p) => p.entry);
  return new Researcher(deps).run(question, archive, onStage);
}

/** Назви записів архіву, на які посилається знахідка (`archive`: 1-based). */
export function archiveTitles(result: ResearchResult): { id: string; title: string }[] {
  return result.archive.flatMap((a) =>
    "item" in a ? [{ id: a.item.id, title: a.title ?? a.preview }] : [],
  );
}

/** Номери, яких ще немає в тексті як `[n]` (модель часто вже вставляє їх сама). */
export function newRefs(text: string, refs: number[]): number[] {
  const inText = new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  return [...new Set(refs)].filter((n) => !inText.has(n));
}

// ───────────────────────────────────────────────────────────── fact check

export const FACT_LAYER = "factcheck.json";

/** Перевірка довільного тексту: нічого не зберігається. */
export function runFactCheck(
  deps: ResearchDeps,
  text: string,
  onStage?: (s: FactCheckStage) => void,
): Promise<FactCheckReport> {
  return new FactChecker(deps).check(text, onStage);
}

/** Перевірка запису: закрита тема → `PrivateItem` без виклику; звіт пишеться в `factcheck.json`. */
export async function factCheckItem(
  deps: ResearchDeps,
  vault: Vault,
  id: string,
  onStage?: (s: FactCheckStage) => void,
): Promise<FactCheckReport> {
  const entry = await vault.readEntry(id);
  if (!entry) throw new Error(`Item ${id} not found`);
  if (inPrivateTopic(entry.item.projectIds, await vault.listProjects())) throw new PrivateItem();
  const report = await runFactCheck(deps, entry.fullText, onStage);
  await vault.writeItemLayer(id, FACT_LAYER, FactCheckReport.toJson(report));
  return report;
}

export async function readFactCheck(vault: Vault, id: string): Promise<FactCheckReport | null> {
  const json = await vault.readItemLayer(id, FACT_LAYER);
  return json && typeof json === "object" && !Array.isArray(json)
    ? FactCheckReport.fromJson(json as Record<string, unknown>)
    : null;
}

export const VERDICT_LOOK: Record<Verdict, { icon: Icon; label: MessageKey; strong: boolean }> = {
  supported: { icon: CheckCircle, label: "verdict.supported", strong: true },
  contradicted: { icon: XCircle, label: "verdict.contradicted", strong: true },
  mixed: { icon: CircleHalf, label: "verdict.mixed", strong: false },
  unverified: { icon: Question, label: "verdict.unverified", strong: false },
};

/** `[1] [3]` для номерів джерел твердження. */
export const refsLabel = (c: ClaimCheck): string => c.sources.map((n) => `[${n}]`).join(" ");

/** Джерело за номером `[n]` (1-based), якщо воно є. */
export const sourceAt = (sources: WebResult[], n: number): WebResult | undefined => sources[n - 1];

// ───────────────────────────────────────────────────────────── hook

export type TaskState<T, S extends string> =
  | { status: "idle" }
  | { status: "running"; stage: S | null }
  | { status: "done"; value: T }
  | { status: "failed"; problem: AiProblem };

/** Один запуск за раз зі стадіями; застарілий запуск не перезаписує новіший. */
export function useAiTask<T, S extends string>() {
  const [state, setState] = useState<TaskState<T, S>>({ status: "idle" });
  const run = useRef(0);
  const start = useCallback(async (job: (onStage: (s: S) => void) => Promise<T>) => {
    const mine = ++run.current;
    setState({ status: "running", stage: null });
    try {
      const value = await job((stage) => {
        if (mine === run.current) setState({ status: "running", stage });
      });
      if (mine === run.current) setState({ status: "done", value });
    } catch (e) {
      if (mine === run.current) setState({ status: "failed", problem: aiProblem(e) });
    }
  }, []);
  const reset = useCallback(() => {
    run.current++;
    setState({ status: "idle" });
  }, []);
  return { state, start, reset, setState };
}

// ───────────────────────────────────────────────────────────── mock

const MOCK_SOURCES: WebResult[] = [
  {
    title: "Sealed-bid auction",
    url: "https://en.wikipedia.org/wiki/Sealed-bid_auction",
    source: "wikipedia",
    snippet: "In a sealed-bid auction every bidder submits one bid without seeing the others.",
  },
  {
    title: "How strength programs are structured",
    url: "https://example.com/strength-programs",
    source: "keenable",
    snippet: "Three sessions a week with five sets of five repetitions is a common beginner plan.",
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Підставні Gemini і пошук для браузера: однакові відповіді, видимі стадії, без ключів. */
export function mockResearchDeps(opts: { delayMs?: number } = {}): ResearchDeps {
  const delay = opts.delayMs ?? 350;
  const llm: Llm = {
    model: "demo",
    async generateJson({ prompt, schema }) {
      await sleep(delay);
      const props = Object.keys((schema.properties as Record<string, unknown>) ?? {});
      if (props.includes("queries")) {
        return {
          gaps: ["How other people structure the idea", "Concrete numbers"],
          queries: [{ query: "demo topic overview", language: "en" }],
        };
      }
      if (props.includes("findings")) {
        return {
          known: "Your archive already mentions this topic in a few saved items.",
          findings: [
            { text: "Bidders submit one hidden bid each.", sources: [1], archive: [1] },
            { text: "A common beginner plan is five sets of five.", sources: [2], archive: [] },
          ],
          gaps: ["No source compares the options in numbers."],
        };
      }
      if (props.includes("claims")) {
        const text = prompt.replace(/^Text:\n"""\n/, "").replace(/\n"""$/, "");
        const sentences = text
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 8)
          .slice(0, 3);
        return {
          claims: sentences.map((claim) => ({
            claim,
            query: claim.split(/\s+/).slice(0, 5).join(" "),
            language: "en",
          })),
        };
      }
      if (props.includes("verdicts")) {
        const count = (prompt.match(/^\d+\. /gm) ?? []).length;
        const kinds = ["supported", "mixed", "unverified"] as const;
        return {
          summary: "Demo result: canned verdicts, no real check was made.",
          verdicts: Array.from({ length: count }, (_, i) => ({
            claim: i + 1,
            verdict: kinds[i % kinds.length],
            basis: "sources",
            explanation: "Canned explanation for the demo.",
            sources: i % kinds.length === 2 ? [] : [1],
          })),
        };
      }
      return { answer: "Demo answer based on your saved items [1]. A second point follows [2]." };
    },
  };
  const search: WebSearch = {
    id: "demo",
    async search(query, o) {
      await sleep(delay);
      return MOCK_SOURCES.map((r) => ({ ...r, snippet: `${r.snippet} (${query})` })).slice(
        0,
        o?.limit ?? 3,
      );
    },
  };
  return { llm, searches: [search] };
}
