import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CommandError,
  defineCommand,
  MAX_PROPOSAL_INPUT_CHARS,
  MemoryProposalStore,
  type Proposal,
  type ProposalDecision,
  proposalObjectId,
  Registry,
  type RunMeta,
  runCli,
  uuidv5,
} from "./index";

interface Ctx {
  log: string[];
}

const add = defineCommand<
  Ctx,
  z.ZodObject<{
    amount: z.ZodNumber;
    tags: z.ZodOptional<z.ZodArray<z.ZodString>>;
    dryRun: z.ZodDefault<z.ZodBoolean>;
  }>,
  { total: number }
>({
  id: "finance.tx.add",
  summary: "Record a transaction",
  input: z.object({
    amount: z.number(),
    tags: z.array(z.string()).optional(),
    dryRun: z.boolean().default(false),
  }),
  mutates: true,
  run: async (input, ctx) => {
    ctx.log.push(`add ${input.amount} ${input.tags?.join("+") ?? ""} ${input.dryRun}`);
    return { total: input.amount };
  },
});

const list = defineCommand<Ctx, z.ZodObject, string[]>({
  id: "finance.tx.list",
  summary: "List transactions",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx) => ctx.log,
});

function setup() {
  const registry = new Registry<Ctx>(
    [add, list],
    undefined,
    () => new Date("2026-12-11T00:00:00Z"),
  );
  const ctx: Ctx = { log: [] };
  const out: string[] = [];
  const err: string[] = [];
  const run = (...argv: string[]) =>
    runCli(argv, registry, ctx, { out: (t) => out.push(t), err: (t) => err.push(t) });
  return { registry, ctx, out, err, run };
}

describe("commands", () => {
  it("rejects bad ids", () => {
    expect(() => defineCommand({ ...list, id: "List" })).toThrow(/Bad command id/);
  });

  it("lets the user change data directly", async () => {
    const { registry, ctx } = setup();
    const r = await registry.invoke("finance.tx.add", { amount: 5 }, ctx, { caller: "user" });
    expect(r).toEqual({ status: "done", output: { total: 5 } });
    expect(ctx.log).toEqual(["add 5  false"]);
  });

  it("turns an unconfirmed agent change into a proposal, applied later", async () => {
    const { registry, ctx } = setup();
    const r = await registry.invoke("finance.tx.add", { amount: 7 }, ctx, {
      caller: "agent",
      reason: "lunch",
    });
    expect(r.status).toBe("proposed");
    expect(ctx.log).toEqual([]);
    const [p] = await registry.proposals.list();
    expect(p).toMatchObject({
      command: "finance.tx.add",
      input: { amount: 7, dryRun: false },
      reason: "lunch",
    });
    await registry.apply(p?.id ?? "", ctx);
    expect(ctx.log).toEqual(["add 7  false"]);
    expect(await registry.proposals.list()).toEqual([]);
  });

  it("parses CLI flags by the input schema", async () => {
    const { ctx, run, out } = setup();
    expect(
      await run(
        "finance",
        "tx",
        "add",
        "--amount",
        "12.5",
        "--tags",
        "food,cafe",
        "--dry-run",
        "--yes",
      ),
    ).toBe(0);
    expect(ctx.log).toEqual(["add 12.5 food+cafe true"]);
    expect(out.at(-1)).toContain('"total": 12.5');
  });

  it("proposes from the CLI without --yes", async () => {
    const { ctx, run, out, registry } = setup();
    await run("finance", "tx", "add", "--amount=3");
    expect(ctx.log).toEqual([]);
    expect(out.at(-1)).toMatch(/^Proposed .*life proposals apply/);
    const [p] = await registry.proposals.list();
    await run("proposals", "apply", p?.id ?? "");
    expect(ctx.log).toEqual(["add 3  false"]);
  });

  it("reports invalid input with exit code 2", async () => {
    const { run, err } = setup();
    expect(await run("finance", "tx", "add", "--amount", "abc", "--yes")).toBe(2);
    expect(err.at(-1)).toContain("amount");
    expect(await run("finance", "nope")).toBe(2);
  });

  it("shows help step by step", async () => {
    const { run, out } = setup();
    await run("help");
    expect(out.at(-1)).toContain("finance      2 commands");
    await run("help", "finance");
    expect(out.at(-1)).toContain("life finance tx add");
    await run("help", "finance", "tx", "add");
    expect(out.at(-1)).toContain("--amount <number>  required");
    expect(out.at(-1)).toContain("--dry-run <boolean>");
  });

  it("exposes commands as tools", () => {
    const { registry } = setup();
    const [tool] = registry.toolDefinitions("finance.tx.add");
    expect(tool?.name).toBe("finance__tx__add");
    expect(tool?.input_schema).toMatchObject({ type: "object", required: ["amount"] });
    expect(registry.fromToolName("finance__tx__list")?.id).toBe("finance.tx.list");
  });
});

/** Сховище зі статусами (як таблиця agent_proposal). */
class StatusStore extends MemoryProposalStore {
  async decide(id: string, d: ProposalDecision) {
    const p = await this.get(id);
    if (p) await this.save({ ...p, ...d });
  }
}

describe("caller and persistent proposals", () => {
  interface CallerCtx {
    seen: Array<{ caller: string | undefined; meta: RunMeta | undefined }>;
    caller?: "user" | "agent";
  }
  const note = defineCommand<CallerCtx, z.ZodObject<{ text: z.ZodString }>, string>({
    id: "notes.create",
    summary: "Create a note",
    input: z.object({ text: z.string() }),
    mutates: true,
    run: async (i, ctx, meta) => {
      ctx.seen.push({ caller: ctx.caller, meta });
      return i.text;
    },
  });
  const now = () => new Date("2026-12-14T10:00:00Z");

  it("passes the caller to run; applied agent proposals run as the agent", async () => {
    const registry = new Registry<CallerCtx>([note], undefined, now);
    const ctx: CallerCtx = { seen: [] };
    await registry.invoke("notes.create", { text: "a" }, ctx, { caller: "user" });
    const r = await registry.invoke("notes.create", { text: "b" }, ctx, { caller: "agent" });
    expect(ctx.seen).toHaveLength(1);
    if (r.status !== "proposed") throw new Error("expected a proposal");
    expect(await registry.apply(r.proposal.id, ctx)).toBe("b");
    expect(ctx.seen).toEqual([
      { caller: undefined, meta: { caller: "user" } },
      { caller: "agent", meta: { caller: "agent", proposalId: r.proposal.id } },
    ]);
    expect(ctx.caller).toBeUndefined();
    // Store without statuses: removed after apply.
    expect(await registry.proposals.list()).toEqual([]);
  });

  it("keeps decided proposals with a status when the store supports it", async () => {
    const registry = new Registry<CallerCtx>([note], new StatusStore(), now);
    const ctx: CallerCtx = { seen: [] };
    const a = await registry.invoke("notes.create", { text: "a" }, ctx, { caller: "agent" });
    const b = await registry.invoke("notes.create", { text: "b" }, ctx, { caller: "agent" });
    if (a.status !== "proposed" || b.status !== "proposed") throw new Error("expected proposals");
    await registry.apply(a.proposal.id, ctx);
    await registry.reject(b.proposal.id);
    const byId = async (id: string) => {
      const p = (await registry.proposals.get(id)) as Proposal;
      return [p.status, p.decidedAt, p.result];
    };
    expect(await byId(a.proposal.id)).toEqual(["applied", "2026-12-14T10:00:00.000Z", "a"]);
    expect(await byId(b.proposal.id)).toEqual(["rejected", "2026-12-14T10:00:00.000Z", undefined]);
    expect(await registry.proposals.list()).toHaveLength(2);
    expect(await registry.pendingProposals()).toEqual([]);
    await expect(registry.apply(a.proposal.id, ctx)).rejects.toMatchObject({
      code: "proposal_decided",
    });
    await expect(registry.reject(b.proposal.id)).rejects.toBeInstanceOf(CommandError);
    expect(ctx.seen).toHaveLength(1);
  });

  it("runs a proposal once when apply is called twice at the same time", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow = defineCommand<CallerCtx, z.ZodObject<{ text: z.ZodString }>, string>({
      ...note,
      run: async (i, ctx, meta) => {
        ctx.seen.push({ caller: ctx.caller, meta });
        await gate;
        return i.text;
      },
    });
    const registry = new Registry<CallerCtx>([slow], new StatusStore(), now);
    const ctx: CallerCtx = { seen: [] };
    const r = await registry.invoke("notes.create", { text: "x" }, ctx, { caller: "agent" });
    if (r.status !== "proposed") throw new Error("expected a proposal");
    const first = registry.apply(r.proposal.id, ctx);
    const second = registry.apply(r.proposal.id, ctx);
    release();
    expect(await Promise.all([first, second])).toEqual(["x", "x"]);
    expect(ctx.seen).toHaveLength(1);
    // Afterwards the proposal is decided: a third apply is refused, nothing runs again.
    await expect(registry.apply(r.proposal.id, ctx)).rejects.toMatchObject({
      code: "proposal_decided",
    });
    expect(ctx.seen).toHaveLength(1);
  });

  it("refuses oversized proposals with a typed error", async () => {
    const registry = new Registry<CallerCtx>([note], undefined, now);
    const text = "x".repeat(MAX_PROPOSAL_INPUT_CHARS + 1);
    await expect(
      registry.invoke("notes.create", { text }, { seen: [] }, { caller: "agent" }),
    ).rejects.toMatchObject({ code: "proposal_too_large" });
    expect(await registry.proposals.list()).toEqual([]);
  });

  it("derives deterministic object ids from a proposal id", async () => {
    const a = await proposalObjectId("019b1c00-0000-7000-8000-000000000001");
    expect(a).toBe(await proposalObjectId("019b1c00-0000-7000-8000-000000000001", 0));
    expect(a).not.toBe(await proposalObjectId("019b1c00-0000-7000-8000-000000000001", 1));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    // RFC 9562 test vector: DNS namespace, "www.example.com".
    expect(await uuidv5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2",
    );
  });
});
