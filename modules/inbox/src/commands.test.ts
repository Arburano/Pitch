import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Registry } from "@study/commands";
import { Vault } from "@study/vault";
import { nodeFs } from "@study/vault/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type InboxCtx, inboxCommands, type ItemSummary, parseSince } from "./commands";

describe("inbox commands", () => {
  let root: string;
  let ctx: InboxCtx;
  let registry: Registry<InboxCtx>;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "inbox_cmd"));
    ctx = { vault: new Vault(nodeFs, root, { deviceKind: "pc" }) };
    registry = new Registry(inboxCommands);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const user = (id: string, input: unknown) => registry.invoke(id, input, ctx, { caller: "user" });

  it("adds, lists, finds and shows items", async () => {
    const added = await user("inbox.add", {
      text: "https://example.com/solar-charger",
      note: "for sport?",
    });
    expect(added).toMatchObject({
      status: "done",
      output: { result: "created", item: { kind: "link" } },
    });
    await user("inbox.add", { text: "idea: weekly budget review" });

    const listed = await user("inbox.list", { since: "today" });
    const items = (listed as { output: ItemSummary[] }).output;
    expect(items).toHaveLength(2);
    expect(items[1]?.title).toBe("example.com — solar charger");
    expect(items[1]?.pending).toContain("fetch");

    const found = (await user("inbox.list", { query: "budget" })) as { output: ItemSummary[] };
    expect(found.output.map((i) => i.title)).toEqual([null]);

    const shown = await user("inbox.show", { id: items[1]?.id });
    expect(shown).toMatchObject({
      output: { note: "for sport?", text: "https://example.com/solar-charger" },
    });
  });

  it("lets the agent only propose a delete", async () => {
    const added = (await user("inbox.add", { text: "temp" })) as { output: { item: ItemSummary } };
    const id = added.output.item.id;
    const r = await registry.invoke("inbox.delete", { id }, ctx, { caller: "agent" });
    expect(r.status).toBe("proposed");
    expect(await ctx.vault.readItem(id)).not.toBeNull();
    expect((await ctx.vault.readItem(id))?.deleted).toBe(false);
  });

  it("manages topics", async () => {
    await user("inbox.topic.add", { name: "Спорт", localOnly: true });
    expect(await user("inbox.topic.list", {})).toMatchObject({
      output: [{ id: "sport", name: "Спорт", localOnly: true }],
    });
  });

  it("parses --since", () => {
    const now = new Date("2026-12-11T15:00:00Z");
    expect(parseSince("24h", now).toISOString()).toBe("2026-12-10T15:00:00.000Z");
    expect(parseSince("7d", now).toISOString()).toBe("2026-12-04T15:00:00.000Z");
    expect(() => parseSince("soon", now)).toThrow(/Bad --since/);
  });
});
