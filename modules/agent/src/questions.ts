import { uuidv5 } from "@study/commands";
import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { cleanText } from "./safety";
import type { AgentLanguage } from "./types";

export type QuestionRow = Row<typeof schema.agentQuestion>;
export type QuestionStatus = QuestionRow["status"];
export type QuestionOrigin = QuestionRow["origin"];

/** Простір імен id, похідних від питань агента (повідомлення-відповідь). */
export const QUESTION_NAMESPACE = "8d0b6f3e-2a51-4c7e-b9d4-61e5a0c7f2b3";

/** Id повідомлення-відповіді: один на питання — дві відповіді з різних пристроїв зливаються. */
export const answerMessageId = (questionId: string) =>
  uuidv5(`answer:${questionId}`, QUESTION_NAMESPACE);

/** Злиття статусів питання з різних пристроїв: answered > expired > superseded > open. */
export const QUESTION_STATUS_RANK: Record<QuestionStatus, number> = {
  open: 0,
  superseded: 1,
  expired: 2,
  answered: 3,
};

export const MAX_OPTIONS = 6;
export const MIN_OPTIONS = 2;

const actionSchema = z
  .object({
    command: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("id of a data-changing tool, e.g. ws.day.move"),
    input: z.record(z.string(), z.unknown()).default({}).describe("input of that command"),
  })
  .describe("optional change that choosing this option applies (no separate confirmation)");

export const optionSchema = z.object({
  id: z.string().trim().min(1).max(40).describe("short unique id, e.g. 'tomorrow'"),
  label: z.string().trim().min(1).max(40).describe("button text"),
  detail: z.string().trim().max(120).optional().describe("one line under the button"),
  action: actionSchema.optional(),
});

/** Вхід `agent.ask` (вбудований інструмент) і `agent.question.create` (планувальник, хост). */
export const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
  options: z.array(optionSchema).min(MIN_OPTIONS).max(MAX_OPTIONS),
  multi: z.boolean().default(false).describe("allow choosing several options"),
  allowOther: z.boolean().default(false).describe("show a free-text 'Other…' field"),
  expiresAt: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("UTC ISO time when the question closes; default: end of the local day"),
  defaultId: z
    .string()
    .max(40)
    .optional()
    .describe("highlighted option id (does nothing by itself)"),
});
export type AskInput = z.output<typeof askSchema>;

/** Варіант у `options_json`: `proposalId` — пропозиція дії, створена під час питання. */
export interface QuestionOption {
  id: string;
  label: string;
  detail?: string;
  action?: { command: string; input: Record<string, unknown> };
  proposalId?: string;
}

export interface QuestionAnswer {
  optionIds: string[];
  other?: string;
  /** Відповідь дали з дії сповіщення (UI: «зі шторки»). */
  via?: "notification";
}

/** Питання з розібраними JSON-полями й ефективним статусом — те, що повертають команди. */
export interface QuestionView {
  id: string;
  threadId: string;
  messageId: string | null;
  question: string;
  options: QuestionOption[];
  multi: boolean;
  allowOther: boolean;
  expiresAt: string | null;
  defaultId: string | null;
  status: QuestionStatus;
  answer: QuestionAnswer | null;
  answeredAt: string | null;
  origin: QuestionOrigin;
  createdAt: string;
  /** Id повідомлення-відповіді (якщо є). */
  answerMessageId: string | null;
}

const parseJson = (json: string | null): unknown => {
  if (json == null) return null;
  try {
    return JSON.parse(json);
  } catch {
    // Битий JSON з іншого пристрою — як відсутній.
    return null;
  }
};

export function parseOptions(json: string): QuestionOption[] {
  const v = parseJson(json);
  if (!Array.isArray(v)) return [];
  return v.filter(
    (o): o is QuestionOption =>
      !!o && typeof o === "object" && typeof o.id === "string" && typeof o.label === "string",
  );
}

export function parseAnswer(json: string | null): QuestionAnswer | null {
  const v = parseJson(json) as { optionIds?: unknown; other?: unknown; via?: unknown } | null;
  if (!v || typeof v !== "object" || !Array.isArray(v.optionIds)) return null;
  return {
    optionIds: v.optionIds.filter((x): x is string => typeof x === "string"),
    ...(typeof v.other === "string" && v.other ? { other: v.other } : {}),
    ...(v.via === "notification" ? { via: "notification" as const } : {}),
  };
}

type AnswerMessage = Pick<Row<typeof schema.agentMessage>, "id" | "answerJson" | "createdAt">;

/**
 * Ефективний стан: найвищий статус серед рядка (LWW), повідомлення-відповіді (воно окремий
 * рядок, тож переживає пізніший запис «superseded»/«expired» з іншого пристрою) і терміну.
 */
export function toQuestion(
  row: QuestionRow,
  answerMsg: AnswerMessage | null | undefined,
  now: Date,
): QuestionView {
  let status: QuestionStatus = row.status;
  let answer = parseAnswer(row.answerJson);
  let answeredAt = row.answeredAt;
  const fromMsg = answerMsg ? parseAnswer(answerMsg.answerJson) : null;
  if (answerMsg && fromMsg) {
    status = "answered";
    answer = fromMsg;
    answeredAt ??= new Date(answerMsg.createdAt).toISOString();
  }
  if (
    QUESTION_STATUS_RANK[status] < QUESTION_STATUS_RANK.expired &&
    row.expiresAt &&
    Date.parse(row.expiresAt) <= now.getTime()
  ) {
    status = "expired";
  }
  return {
    id: row.id,
    threadId: row.threadId,
    messageId: row.messageId,
    question: row.question,
    options: parseOptions(row.optionsJson),
    multi: row.multi,
    allowOther: row.allowOther,
    expiresAt: row.expiresAt,
    defaultId: row.defaultId,
    status,
    answer: status === "answered" ? answer : null,
    answeredAt: status === "answered" ? answeredAt : null,
    origin: row.origin,
    createdAt: new Date(row.createdAt).toISOString(),
    answerMessageId: answerMsg && fromMsg ? answerMsg.id : null,
  };
}

const repos = (store: LocalStore) => ({
  questions: createRepository(store, schema.agentQuestion),
  messages: createRepository(store, schema.agentMessage),
});

/** Питання (усі або однієї розмови) з ефективним статусом, від найстаріших. */
export async function questionViews(
  store: LocalStore,
  now: Date,
  threadId?: string,
): Promise<QuestionView[]> {
  const r = repos(store);
  const rows = threadId
    ? await r.questions.list(eq(schema.agentQuestion.threadId, threadId))
    : await r.questions.list();
  const answers = new Map<string, AnswerMessage>();
  const msgs = threadId
    ? await r.messages.list(eq(schema.agentMessage.threadId, threadId))
    : await r.messages.list();
  for (const m of msgs) if (m.answerOf) answers.set(m.answerOf, m);
  return rows
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .map((q) => toQuestion(q, answers.get(q.id), now));
}

export async function questionView(
  store: LocalStore,
  id: string,
  now: Date,
): Promise<QuestionView | null> {
  const r = repos(store);
  const row = await r.questions.get(id);
  if (!row) return null;
  const msg = await r.messages.get(await answerMessageId(id));
  return toQuestion(row, msg?.answerOf === id ? msg : null, now);
}

/** Id пропозицій, що належать варіантам питань (їх не показуємо окремими картками). */
export async function questionProposalIds(store: LocalStore): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const q of await repos(store).questions.list()) {
    for (const o of parseOptions(q.optionsJson)) if (o.proposalId) ids.add(o.proposalId);
  }
  return ids;
}

/**
 * Кінець місцевого дня (23:59:59.999 у поясі) як UTC ISO — типовий термін питання.
 * Пояс без DST-сюрпризів: зсув рахується для самої півночі наступного дня.
 */
export function endOfLocalDay(now: Date, timeZone: string): string {
  const offsetAt = (t: number): number => {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(t));
      const n = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
      const asUtc = Date.UTC(
        n("year"),
        n("month") - 1,
        n("day"),
        n("hour"),
        n("minute"),
        n("second"),
      );
      return asUtc - Math.floor(t / 1000) * 1000;
    } catch {
      return 0;
    }
  };
  const local = new Date(now.getTime() + offsetAt(now.getTime()));
  const nextMidnightLocal = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + 1,
  );
  let utc = nextMidnightLocal - offsetAt(nextMidnightLocal);
  utc = nextMidnightLocal - offsetAt(utc);
  return new Date(utc - 1).toISOString();
}

/** Перевірки, яких не виразити схемою: унікальні id, `defaultId` серед варіантів, термін у майбутньому. */
export function validateAsk(input: AskInput, now: Date): string | null {
  const ids = input.options.map((o) => o.id);
  if (new Set(ids).size !== ids.length) return "Option ids must be unique";
  if (input.defaultId && !ids.includes(input.defaultId))
    return `defaultId ${input.defaultId} is not one of the options`;
  if (input.expiresAt && Date.parse(input.expiresAt) <= now.getTime())
    return "expiresAt must be in the future";
  return null;
}

/** Рядок «Обрано: …» мовою розмови (текст повідомлення-відповіді). */
export function answerText(
  lang: AgentLanguage,
  q: Pick<QuestionView, "options">,
  answer: QuestionAnswer,
): string {
  const labels = answer.optionIds
    .map((id) => q.options.find((o) => o.id === id)?.label ?? id)
    .map((l) => cleanText(l, 60));
  const other = answer.other ? cleanText(answer.other, 500) : "";
  const parts: string[] = [];
  if (labels.length > 0) parts.push(`${lang === "uk" ? "Обрано" : "Chosen"}: ${labels.join(", ")}`);
  if (other) parts.push(`${lang === "uk" ? "Інше" : "Other"}: ${other}`);
  return parts.join("\n");
}

/** Питання для моделі в історії (після тексту відповіді асистента). */
export function questionForModel(q: QuestionView): string {
  const opts = q.options
    .map(
      (o) =>
        `${o.id} = ${cleanText(o.label, 60)}${o.action ? ` (applies ${o.action.command})` : ""}`,
    )
    .join("; ");
  return `[asked the user, question ${q.id} (${q.status}): ${cleanText(q.question, 300)} | options: ${opts}${q.multi ? " | several allowed" : ""}${q.allowOther ? " | free text allowed" : ""}]`;
}

/** Хвіст повідомлення-відповіді для моделі: id варіантів, щоб не гадати за назвами. */
export function answerForModel(questionId: string, answer: QuestionAnswer): string {
  const other = answer.other ? `; other: ${JSON.stringify(cleanText(answer.other, 500))}` : "";
  return `[answer to question ${questionId}: options ${answer.optionIds.join(", ") || "none"}${other}]`;
}
