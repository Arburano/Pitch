import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineCommand, Registry, runCli } from "./index";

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
