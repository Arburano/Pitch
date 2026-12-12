import { BadResponse, type Llm } from "@study/providers";
import type { ItemEntry, Project, Vault } from "@study/vault";
import type { StepPlan, StepRunner } from "./stepQueue";

/** Зарезервований варіант «нічого не підходить / нова тема». */
export const NEW_TOPIC = "__new__";

export const CLASSIFY_THRESHOLDS = {
  autoP1: 0.75,
  autoGap: 0.2,
  knnBypass: 0.9,
  alsoMin: 0.7,
  candidatesN: 5,
  eps: 1e-9,
} as const;

/** Скільки символів тексту йде в запит. */
export const CLASSIFY_TEXT_CHARS = 2000;

export const USER_TOPIC_SKIP = "Topic set by user";
/** Користувач відхилив пропозиції тем: крок не запускається, поки не натиснуто «Повторити». */
export const CLASSIFY_DISMISSED = "Suggestions dismissed by user";

export interface ClassifyOption {
  id: string;
  name: string;
  description: string;
  include?: string;
  exclude?: string;
}

export interface ClassifyRequest {
  itemId: string;
  title?: string;
  summary?: string;
  tags?: string[];
  userNote?: string;
  text?: string;
  options: ClassifyOption[];
}

export interface ClassifyResult {
  /** Імовірність для кожного id (і `__new__`), 0..1; сума не обов'язково 1. */
  choice: Record<string, number>;
  /** Незалежне «чи стосується також»; відсутнє = крок пропущено. */
  also?: Record<string, number>;
  model: string;
}

export interface Classifier {
  classify(req: ClassifyRequest): Promise<ClassifyResult>;
}

export interface Candidate {
  id: string;
  p: number;
}

export interface AiProjectRef {
  id: string;
  primary: boolean;
  by: "ai";
  confidence: number;
}

export type ClassifyStatus = "done" | "needs_review";

export interface Decision {
  status: ClassifyStatus;
  proposeNew: boolean;
  projects: AiProjectRef[];
  candidates: Candidate[];
}

export interface DecideInput {
  options: string[];
  choice: Record<string, number> | null;
  also?: Record<string, number> | null;
  /** Два найчастіші проекти серед сусідів за ембедінгом; `null` = гейт пропущено. */
  neighborTop2?: string[] | null;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Чисте рішення за імовірностями (docs/port/specs/auto-topics.md).
 * kNN-гейт вимкнено: `neighborTop2` ігнорується, доки немає ембедінгів (див. `KNN_GATE_ENABLED`).
 */
export const KNN_GATE_ENABLED = false;

export function decide(input: DecideInput, gateEnabled = KNN_GATE_ENABLED): Decision {
  const t = CLASSIFY_THRESHOLDS;
  if (input.options.length === 0 || input.choice === null) {
    return { status: "needs_review", proposeNew: true, projects: [], candidates: [] };
  }
  const ids = new Set([...input.options, NEW_TOPIC]);
  const ranked = Object.entries(input.choice)
    .filter(([id]) => ids.has(id))
    .map(([id, p]) => ({ id, p: clamp01(p) }))
    .sort((a, b) => b.p - a.p);
  const candidates = ranked.slice(0, t.candidatesN);
  const first = ranked[0];
  if (!first) return { status: "needs_review", proposeNew: true, projects: [], candidates };
  const review = (proposeNew: boolean): Decision => ({
    status: "needs_review",
    proposeNew,
    projects: [],
    candidates,
  });
  if (first.id === NEW_TOPIC) return review(true);
  const p1 = first.p;
  const p2 = ranked[1]?.p ?? 0;
  if (p1 < t.autoP1 - t.eps || p1 - p2 < t.autoGap - t.eps) return review(false);
  const top2 = input.neighborTop2;
  if (gateEnabled && top2 && !top2.includes(first.id) && p1 < t.knnBypass - t.eps) {
    return review(false);
  }
  const projects: AiProjectRef[] = [{ id: first.id, primary: true, by: "ai", confidence: p1 }];
  for (const [id, raw] of Object.entries(input.also ?? {})) {
    if (id === first.id || id === NEW_TOPIC || !ids.has(id)) continue;
    const p = clamp01(raw);
    if (p >= t.alsoMin - t.eps) projects.push({ id, primary: false, by: "ai", confidence: p });
  }
  return { status: "done", proposeNew: false, projects, candidates };
}

export const CLASSIFY_SYSTEM = `You sort items of a personal archive into the user's topics.
For every topic id give the probability (0..1) that the item belongs to it as
its main topic ("choice"), and independently the probability that it also
concerns that topic ("also"). Add the id "${NEW_TOPIC}" to "choice" for
"nothing fits / a new topic is needed". Respect the include and exclude hints.
Probabilities need not sum to 1. Use only the ids you are given.`;

export function classifySchema(ids: string[]): Record<string, unknown> {
  const map = (keys: string[]) => ({
    type: "OBJECT",
    properties: Object.fromEntries(keys.map((k) => [k, { type: "NUMBER" }])),
    required: keys,
  });
  return {
    type: "OBJECT",
    properties: { choice: map([...ids, NEW_TOPIC]), also: map(ids) },
    required: ["choice", "also"],
    propertyOrdering: ["choice", "also"],
  };
}

export function classifyPrompt(req: ClassifyRequest): string {
  const lines = ["Topics:"];
  for (const o of req.options) {
    let l = `- id: ${o.id}; name: ${o.name}`;
    if (o.description) l += `; description: ${o.description}`;
    if (o.include) l += `; include: ${o.include}`;
    if (o.exclude) l += `; exclude: ${o.exclude}`;
    lines.push(l);
  }
  lines.push("", "Item:");
  if (req.title) lines.push(`Title: ${req.title}`);
  if (req.summary) lines.push(`Summary: ${req.summary}`);
  if (req.tags && req.tags.length > 0) lines.push(`Tags: ${req.tags.join(", ")}`);
  if (req.userNote) lines.push(`User note: ${req.userNote}`);
  if (req.text) lines.push("Text:", '"""', req.text.slice(0, CLASSIFY_TEXT_CHARS), '"""');
  return `${lines.join("\n")}\n`;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Бере лише відомі id, значення затискає до [0,1], нечислові відкидає. */
function cleanMap(v: unknown, ids: Set<string>): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(v)) return out;
  for (const [k, raw] of Object.entries(v)) {
    if (ids.has(k) && typeof raw === "number" && Number.isFinite(raw)) out[k] = clamp01(raw);
  }
  return out;
}

/** `Classifier` на Gemini Flash (будь-який `Llm`) зі structured output. */
export class GeminiFlashClassifier implements Classifier {
  constructor(private readonly llm: Llm) {}

  async classify(req: ClassifyRequest): Promise<ClassifyResult> {
    const ids = req.options.map((o) => o.id);
    const out = await this.llm.generateJson({
      system: CLASSIFY_SYSTEM,
      prompt: classifyPrompt(req),
      schema: classifySchema(ids),
    });
    if (!isRecord(out.choice)) throw new BadResponse("Model returned no choice");
    const choice = cleanMap(out.choice, new Set([...ids, NEW_TOPIC]));
    for (const id of [...ids, NEW_TOPIC]) choice[id] ??= 0;
    return { choice, also: cleanMap(out.also, new Set(ids)), model: this.llm.model };
  }
}

const hint = (v: unknown): string | undefined => {
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v)) {
    const s = v.filter((e): e is string => typeof e === "string").join("; ");
    return s || undefined;
  }
  return undefined;
};

export function optionOf(p: Project): ClassifyOption {
  const include = hint(p.json.include);
  const exclude = hint(p.json.exclude);
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    ...(include ? { include } : {}),
    ...(exclude ? { exclude } : {}),
  };
}

const projectRefs = (entry: ItemEntry): Record<string, unknown>[] =>
  (Array.isArray(entry.item.json.projects) ? entry.item.json.projects : []).filter(isRecord);

/** `classify` для `StepQueue`: після `enrich`, лише відкриті теми, `by: user` не чіпає. */
export class ClassifyRunner implements StepRunner {
  readonly step = "classify";
  readonly skipsPrivate = true;
  private options: ClassifyOption[] = [];

  constructor(
    private readonly vault: Vault,
    private readonly classifier: Classifier,
  ) {}

  async prepare(): Promise<void> {
    this.options = (await this.vault.listProjects())
      .filter((p) => !p.archived && !p.localOnly)
      .map(optionOf);
  }

  plan(entry: ItemEntry): StepPlan {
    if (projectRefs(entry).some((p) => p.by === "user")) {
      return { kind: "skip", reason: USER_TOPIC_SKIP };
    }
    if (
      entry.item.status.classify === "skipped" &&
      entry.item.errors.classify === CLASSIFY_DISMISSED
    ) {
      return { kind: "skip", reason: CLASSIFY_DISMISSED };
    }
    const enrich = (entry.item.status as Record<string, string | undefined>).enrich ?? "pending";
    if (enrich !== "done" && enrich !== "skipped") return { kind: "wait" };
    if (this.options.length === 0) return { kind: "wait" };
    return { kind: "run" };
  }

  async run(entry: ItemEntry): Promise<void> {
    const item = entry.item;
    const text = entry.fullText.slice(0, CLASSIFY_TEXT_CHARS);
    const res = await this.classifier.classify({
      itemId: item.id,
      ...(item.aiTitle ? { title: item.aiTitle } : {}),
      ...(item.aiSummary ? { summary: item.aiSummary } : {}),
      ...(item.tags.length > 0 ? { tags: item.tags } : {}),
      ...(item.userNote ? { userNote: item.userNote } : {}),
      ...(text.trim() ? { text } : {}),
      options: this.options,
    });
    const d = decide({
      options: this.options.map((o) => o.id),
      choice: res.choice,
      also: res.also ?? null,
    });
    // Користувач міг поставити тему, поки йшов виклик: читаємо запис наново.
    const fresh = (await this.vault.readItem(item.id)) ?? item;
    const current = (Array.isArray(fresh.json.projects) ? fresh.json.projects : []).filter(
      isRecord,
    );
    if (current.some((p) => p.by === "user")) {
      await this.vault.setStep(item.id, "classify", "skipped", { error: USER_TOPIC_SKIP });
      return;
    }
    // Замінюються лише записи by:"ai"; решта лишається як є.
    const kept = current.filter((p) => p.by !== "ai");
    await this.vault.setStep(item.id, "classify", d.status, {
      changes: { projects: [...kept, ...d.projects], candidates: d.candidates },
    });
  }
}
