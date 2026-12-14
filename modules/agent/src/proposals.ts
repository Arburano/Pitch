import {
  CommandError,
  MAX_PROPOSAL_INPUT_CHARS,
  PROPOSAL_NAMESPACE,
  PROPOSAL_STATUS_RANK,
  type Proposal,
  type ProposalDecision,
  type ProposalStatus,
  type ProposalStore,
  uuidv5,
} from "@study/commands";
import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { boundedJson } from "./safety";

export type ProposalRow = Row<typeof schema.agentProposal>;
export type DecisionRow = Row<typeof schema.agentProposalDecision>;

/** Пропозиція з ефективним статусом і розмовою, з якої вона прийшла. */
export type ProposalView = Proposal & { status: ProposalStatus; threadId: string | null };

/** Скільки символів JSON результату зберігати (рядок синкається в Sheets, клітинка ≤ 50 000). */
export const MAX_RESULT_CHARS = 20_000;

function parse(json: string | null): unknown {
  if (json == null) return undefined;
  try {
    return JSON.parse(json);
  } catch {
    // Битий JSON з іншого пристрою — показуємо як текст.
    return json;
  }
}

const rank = (s: ProposalStatus) => PROPOSAL_STATUS_RANK[s];

/**
 * Ефективний стан пропозиції: найвищий статус серед рядка `agent_proposal` (LWW) і журналу
 * рішень `agent_proposal_decision` (append). Так «застосовано» з одного пристрою не губиться,
 * навіть якщо пізніший LWW-запис іншого пристрою поставив «відхилено».
 */
export function toProposal(row: ProposalRow, decisions: readonly DecisionRow[] = []): ProposalView {
  let status: ProposalStatus = row.status;
  let decidedAt = row.decidedAt;
  let resultJson = row.resultJson;
  let note: string | null = null;
  const best = [...decisions].sort(
    (a, b) => rank(b.status) - rank(a.status) || a.decidedAt.localeCompare(b.decidedAt),
  )[0];
  if (best && rank(best.status) >= rank(status)) {
    if (rank(best.status) > rank(status) || best.resultJson != null) resultJson = best.resultJson;
    status = best.status;
    decidedAt = best.decidedAt;
    note = best.note;
  }
  return {
    id: row.id,
    command: row.command,
    summary: row.summary,
    input: parse(row.inputJson),
    createdAt: new Date(row.createdAt).toISOString(),
    ...(row.reason ? { reason: row.reason } : {}),
    status,
    ...(decidedAt ? { decidedAt } : {}),
    ...(resultJson != null ? { result: parse(resultJson) } : {}),
    ...(note ? { decisionNote: note } : {}),
    threadId: row.threadId,
  };
}

export const decisionId = (proposalId: string, status: "applied" | "rejected") =>
  uuidv5(`decision:${proposalId}:${status}`, PROPOSAL_NAMESPACE);

/**
 * Пропозиції в синхронізованій таблиці `agent_proposal`: переживають перезапуск і видно на
 * інших пристроях. Рішення — рядок у журналі `agent_proposal_decision` + оновлення статусу
 * в самому рядку (для простих запитів); вирішену пропозицію `decide` не перезаписує.
 */
export class DbProposalStore implements ProposalStore {
  constructor(private readonly store: LocalStore) {}

  private get repo() {
    return createRepository(this.store, schema.agentProposal);
  }

  private get decisions() {
    return createRepository(this.store, schema.agentProposalDecision);
  }

  async save(p: Proposal): Promise<void> {
    const inputJson = JSON.stringify(p.input ?? {});
    if (inputJson.length > MAX_PROPOSAL_INPUT_CHARS) {
      throw new CommandError(
        "proposal_too_large",
        `${p.command}: input is ${inputJson.length} characters; a proposal takes at most ${MAX_PROPOSAL_INPUT_CHARS}`,
      );
    }
    await this.repo.insert({
      id: p.id,
      command: p.command,
      inputJson,
      summary: p.summary,
      reason: p.reason ?? null,
      status: p.status ?? "pending",
      decidedAt: p.decidedAt ?? null,
      resultJson: p.result === undefined ? null : boundedJson(p.result, MAX_RESULT_CHARS),
    });
  }

  private async decisionsFor(ids?: readonly string[]): Promise<Map<string, DecisionRow[]>> {
    const rows =
      ids?.length === 1
        ? await this.decisions.list(eq(schema.agentProposalDecision.proposalId, ids[0] as string))
        : await this.decisions.list();
    const map = new Map<string, DecisionRow[]>();
    for (const d of rows) map.set(d.proposalId, [...(map.get(d.proposalId) ?? []), d]);
    return map;
  }

  /** Усі пропозиції з ефективним статусом, від найстаріших. */
  async views(): Promise<ProposalView[]> {
    const rows = (await this.repo.list()).sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
    const decisions = await this.decisionsFor();
    return rows.map((r) => toProposal(r, decisions.get(r.id)));
  }

  async view(id: string): Promise<ProposalView | null> {
    const row = await this.repo.get(id);
    if (!row) return null;
    return toProposal(row, (await this.decisionsFor([id])).get(id));
  }

  async list(): Promise<Proposal[]> {
    return this.views();
  }

  async get(id: string): Promise<Proposal | null> {
    return this.view(id);
  }

  async remove(id: string): Promise<void> {
    await this.repo.remove(id);
  }

  /**
   * Записати рішення, якщо пропозиція ще `pending` (перечитується тут же). Вирішену не
   * перезаписує: повторний apply/reject і гонки двох викликів — no-op.
   */
  async decide(id: string, d: ProposalDecision): Promise<void> {
    const current = await this.view(id);
    if (current?.status !== "pending") return;
    const resultJson = d.result === undefined ? null : boundedJson(d.result, MAX_RESULT_CHARS);
    const did = await decisionId(id, d.status);
    if (!(await this.decisions.get(did))) {
      try {
        await this.decisions.insert({
          id: did,
          proposalId: id,
          status: d.status,
          decidedAt: d.decidedAt,
          resultJson,
          note: d.note ?? null,
        });
      } catch (e) {
        // Паралельний виклик устиг записати те саме рішення (PRIMARY KEY) — це й є результат.
        if (!(await this.decisions.get(did))) throw e;
      }
    }
    await this.repo.update(id, { status: d.status, decidedAt: d.decidedAt, resultJson });
  }

  async attachThread(id: string, threadId: string): Promise<void> {
    await this.repo.update(id, { threadId });
  }
}
