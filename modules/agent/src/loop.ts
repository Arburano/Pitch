import { type AnyCommand, CommandError, type Registry, toolName } from "@study/commands";
import type { ChatLlm, ChatTool, ChatToolResult, ChatTurn } from "@study/providers";
import { z } from "zod";
import { askLabel, countOf, limitLabel, limitReply, refsOf, subjectOf, toolLabel } from "./labels";
import { askSchema } from "./questions";
import { canonicalJson, cleanText, sha256Hex, truncate, wrapToolData } from "./safety";
import {
  type AgentLanguage,
  type AgentLimits,
  DEFAULT_POLICY,
  type ToolPolicy,
  type TraceEntry,
} from "./types";

const matches = (id: string, rules: readonly string[]) =>
  rules.some((r) => (r.endsWith(".") ? id.startsWith(r) : id === r));

/** Команди, які бачить агент: дозволені політикою, ніколи не `agent.*`. */
export function exposedCommands<C>(
  registry: Registry<C>,
  policy: ToolPolicy = DEFAULT_POLICY,
): AnyCommand<C>[] {
  return registry.commands.filter(
    (c) => !c.id.startsWith("agent.") && matches(c.id, policy.allow) && !matches(c.id, policy.deny),
  );
}

/** Інструменти для моделі + зворотна мапа ім'я інструмента → id команди. */
export function agentTools<C>(
  registry: Registry<C>,
  policy: ToolPolicy = DEFAULT_POLICY,
): { tools: ChatTool[]; byName: Map<string, string> } {
  const allowed = new Set(exposedCommands(registry, policy).map((c) => c.id));
  const byName = new Map<string, string>();
  const tools: ChatTool[] = [];
  for (const def of registry.toolDefinitions()) {
    const command = registry.fromToolName(def.name);
    if (!command || !allowed.has(command.id)) continue;
    byName.set(def.name, command.id);
    tools.push({ name: def.name, description: def.description, parameters: def.input_schema });
  }
  return { tools, byName };
}

/** Вбудований інструмент `agent.ask` (не команда реєстру; рішення 20 PROACTIVE). */
export const ASK_TOOL_ID = "agent.ask";
export const ASK_TOOL_NAME = toolName(ASK_TOOL_ID);

export const askTool = (): ChatTool => ({
  name: ASK_TOOL_NAME,
  description:
    "Ask the user to choose between 2–6 options (buttons in the app and in the notification). Ends your reply: the answer arrives as the next user message. Options with `action` apply that change when chosen (instead of a separate proposal).",
  parameters: askParameters(),
});

function askParameters(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(askSchema, { io: "input" }) as Record<
    string,
    unknown
  >;
  return schema;
}

/** Вбудований інструмент головної Іскри: доручити завдання агенту команди. */
export const DELEGATE_TOOL_ID = "agent.delegate";
export const DELEGATE_TOOL_NAME = toolName(DELEGATE_TOOL_ID);

export const delegateTool = (): ChatTool => ({
  name: DELEGATE_TOOL_NAME,
  description:
    "Give a task to a specialised agent of the team and get its answer back. Put everything it needs into `task`: it does not see this conversation.",
  parameters: {
    type: "object",
    properties: {
      agent: { type: "string", description: "agent id or name from the team list" },
      task: { type: "string", description: "what to do, with the needed facts" },
    },
    required: ["agent", "task"],
  },
});

export const MAX_DELEGATIONS = 3;

export interface DelegateResult {
  name: string;
  text: string;
  proposalIds: string[];
}
export type DelegateHandler = (args: Record<string, unknown>) => Promise<DelegateResult>;

/** Хост циклу для `agent.ask`: зберігає питання й повертає його id; помилка — текст для моделі. */
export type AskHandler = (args: Record<string, unknown>, reason?: string) => Promise<string>;

export interface TurnResult {
  text: string;
  trace: TraceEntry[];
  proposalIds: string[];
  rounds: number;
  toolCalls: number;
  /** Питання, яке поставила модель (хід завершено на ньому). */
  questionId?: string;
}

export interface TurnOptions<C> {
  llm: ChatLlm;
  registry: Registry<C>;
  toolCtx: C;
  system: string;
  /** Історія разом з новим повідомленням користувача в кінці. */
  turns: ChatTurn[];
  limits: AgentLimits;
  language: AgentLanguage;
  policy?: ToolPolicy;
  /** Викликається, щойно створено пропозицію (напр. прив'язати її до розмови). */
  onProposal?: (proposalId: string) => Promise<void>;
  /** Є — модель бачить інструмент `agent.ask`; виклик завершує хід. */
  ask?: AskHandler;
  /** Є — модель бачить `agent.delegate`. */
  delegate?: DelegateHandler;
}

const errorText = (e: unknown) =>
  e instanceof CommandError
    ? e.message
    : e instanceof Error
      ? `${e.name}: ${e.message}`
      : String(e);

/**
 * Один хід агента: модель → виклики інструментів через реєстр з `caller: "agent"` (читання
 * виконуються, зміни стають пропозиціями) → результати як недовірені дані → … → відповідь.
 * Ліміти: `maxRounds` запитів з інструментами, `maxToolCalls` викликів, `maxResultChars` на результат.
 * Помилки моделі (`ProviderError`) пробрасуються як є.
 */
export async function runAgentTurn<C>(opts: TurnOptions<C>): Promise<TurnResult> {
  const { llm, registry, limits, language } = opts;
  const { tools, byName } = agentTools(registry, opts.policy);
  if (opts.ask) tools.push(askTool());
  if (opts.delegate) tools.push(delegateTool());
  let delegations = 0;
  const turns = [...opts.turns];
  const trace: TraceEntry[] = [];
  const proposalIds: string[] = [];
  /** Однакова зміна двічі за хід — та сама пропозиція. */
  const proposedByKey = new Map<string, string>();
  let calls = 0;

  for (let round = 1; ; round++) {
    const reply = await llm.chat({ system: opts.system, turns, tools });
    if (reply.toolCalls.length === 0) {
      return { text: reply.text, trace, proposalIds, rounds: round, toolCalls: calls };
    }
    if (round > limits.maxRounds) {
      trace.push({ kind: "limit", label: limitLabel(language) });
      return {
        text: reply.text || limitReply(language),
        trace,
        proposalIds,
        rounds: round,
        toolCalls: calls,
      };
    }
    turns.push({ role: "assistant", text: reply.text, toolCalls: reply.toolCalls });
    const results: ChatToolResult[] = [];
    let capped = false;
    let questionId: string | undefined;
    for (const call of reply.toolCalls) {
      const respond = (output: Record<string, unknown>) =>
        results.push({ callId: call.id, name: call.name, output });
      if (opts.ask && call.name === ASK_TOOL_NAME) {
        if (questionId) {
          respond({ status: "error", error: "Only one question per reply." });
          continue;
        }
        if (calls >= limits.maxToolCalls) {
          capped = true;
          respond({
            status: "error",
            error: "Tool call limit for this reply reached. Answer now.",
          });
          continue;
        }
        calls++;
        try {
          questionId = await opts.ask(
            call.args,
            reply.text ? cleanText(reply.text, 300) : undefined,
          );
          trace.push({
            kind: "tool",
            command: ASK_TOOL_ID,
            status: "done",
            questionId,
            label: askLabel(language),
          });
          respond({ status: "asked", questionId });
        } catch (e) {
          const error = cleanText(errorText(e), 500);
          trace.push({
            kind: "tool",
            command: ASK_TOOL_ID,
            status: "error",
            error,
            label: toolLabel(language, ASK_TOOL_ID, "error"),
          });
          respond({ status: "error", error });
        }
        continue;
      }
      if (opts.delegate && call.name === DELEGATE_TOOL_NAME) {
        if (calls >= limits.maxToolCalls || delegations >= MAX_DELEGATIONS) {
          capped = true;
          respond({ status: "error", error: "Delegation limit reached. Answer now." });
          continue;
        }
        calls++;
        delegations++;
        try {
          const d = await opts.delegate(call.args);
          proposalIds.push(...d.proposalIds);
          trace.push({
            kind: "tool",
            command: DELEGATE_TOOL_ID,
            status: "done",
            label: language === "uk" ? `Доручив: ${d.name}` : `Asked ${d.name}`,
          });
          respond({
            status: "ok",
            proposals: d.proposalIds.length,
            data: wrapToolData(DELEGATE_TOOL_ID, { agent: d.name, answer: d.text }, 6000),
          });
        } catch (e) {
          const error = cleanText(errorText(e), 500);
          trace.push({
            kind: "tool",
            command: DELEGATE_TOOL_ID,
            status: "error",
            error,
            label: toolLabel(language, DELEGATE_TOOL_ID, "error"),
          });
          respond({ status: "error", error });
        }
        continue;
      }
      const commandId = byName.get(call.name);
      if (!commandId) {
        trace.push({
          kind: "tool",
          command: truncate(call.name, 80),
          status: "refused",
          label: toolLabel(language, truncate(call.name, 80), "refused"),
        });
        respond({ status: "error", error: `Unknown or unavailable tool ${call.name}` });
        continue;
      }
      if (calls >= limits.maxToolCalls) {
        capped = true;
        respond({ status: "error", error: "Tool call limit for this reply reached. Answer now." });
        continue;
      }
      calls++;
      const key = await sha256Hex(canonicalJson({ command: commandId, args: call.args }));
      const already = proposedByKey.get(key);
      if (already) {
        respond({ status: "proposed", proposalId: already, message: "Already proposed." });
        continue;
      }
      try {
        const r = await registry.invoke(commandId, call.args, opts.toolCtx, {
          caller: "agent",
          ...(reply.text ? { reason: cleanText(reply.text, 300) } : {}),
        });
        if (r.status === "proposed") {
          proposedByKey.set(key, r.proposal.id);
          proposalIds.push(r.proposal.id);
          await opts.onProposal?.(r.proposal.id);
          trace.push({
            kind: "tool",
            command: commandId,
            status: "proposed",
            proposalId: r.proposal.id,
            label: toolLabel(language, commandId, "proposed", {
              subject: subjectOf(r.proposal.input),
            }),
          });
          respond({
            status: "proposed",
            proposalId: r.proposal.id,
            message:
              "Nothing changed yet: saved as a proposal that the user will confirm or reject. Tell the user what you proposed.",
          });
        } else {
          const count = countOf(r.output);
          const refs = refsOf(commandId, r.output);
          trace.push({
            kind: "tool",
            command: commandId,
            status: "done",
            label: toolLabel(language, commandId, "done", { count }),
            ...(count == null ? {} : { count }),
            ...(refs.length > 0 ? { refs } : {}),
          });
          respond({ status: "ok", data: wrapToolData(commandId, r.output, limits.maxResultChars) });
        }
      } catch (e) {
        // Тексти помилок (URL, заголовки) — без ключів і маркерів обгортки: ідуть у модель і в БД.
        const error = cleanText(errorText(e), 500);
        trace.push({
          kind: "tool",
          command: commandId,
          status: "error",
          error,
          label: toolLabel(language, commandId, "error"),
        });
        respond({ status: "error", error });
      }
    }
    turns.push({ role: "tool", results });
    if (questionId) {
      // Питання завершує відповідь: відповідь користувача прийде новим ходом (рішення 20).
      return { text: reply.text, trace, proposalIds, rounds: round, toolCalls: calls, questionId };
    }
    if (capped && !trace.some((t) => t.kind === "limit")) {
      trace.push({ kind: "limit", label: limitLabel(language) });
    }
  }
}
