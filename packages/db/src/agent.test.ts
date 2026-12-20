import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createRepository, openStore, pendingCount, SYNCED_TABLES, schema } from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

describe("agent tables", () => {
  it("registers agent_thread, agent_message and agent_proposal as lww", () => {
    expect(SYNCED_TABLES.agent_thread.mode).toBe("lww");
    expect(SYNCED_TABLES.agent_message.mode).toBe("lww");
    expect(SYNCED_TABLES.agent_proposal.mode).toBe("lww");
  });

  it("stores a thread with messages and a proposal with defaults", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const threads = createRepository(store, schema.agentThread);
    const messages = createRepository(store, schema.agentMessage);
    const proposals = createRepository(store, schema.agentProposal);

    const t = await threads.insert({ title: "План на день" });
    const m = await messages.insert({ threadId: t.id, role: "user", text: "Що на сьогодні?" });
    expect(m).toMatchObject({ traceJson: "[]", proposalIdsJson: "[]", seq: 0 });
    await messages.insert({ threadId: t.id, role: "assistant", text: "Три задачі.", seq: 1 });

    const p = await proposals.insert({
      command: "ws.task.add",
      inputJson: JSON.stringify({ title: "Купити хліб" }),
      summary: "Create a task",
      threadId: t.id,
    });
    expect(p).toMatchObject({ status: "pending", reason: null, decidedAt: null, resultJson: null });
    const decided = await proposals.update(p.id, {
      status: "applied",
      decidedAt: "2026-12-14T10:00:00.000Z",
      resultJson: "{}",
    });
    expect(decided?.status).toBe("applied");

    const rows = await messages.list(eq(schema.agentMessage.threadId, t.id));
    expect(rows.map((r) => r.role).sort()).toEqual(["assistant", "user"]);
    expect(await pendingCount(store)).toBe(5);

    expect(await threads.remove(t.id)).toBe(true);
    expect(await threads.get(t.id)).toBeUndefined();
  });
});

describe("agent model selection (W8a)", () => {
  it("stores the per-thread model override, the reply model and ws_setting rows", async () => {
    expect(SYNCED_TABLES.ws_setting.mode).toBe("lww");
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const threads = createRepository(store, schema.agentThread);
    const messages = createRepository(store, schema.agentMessage);
    const settings = createRepository(store, schema.wsSetting);

    const t = await threads.insert({ title: "Огляди" });
    expect(t.model).toBeNull();
    const moved = await threads.update(t.id, { model: "gemini:gemini-flash-lite-latest" });
    expect(moved?.model).toBe("gemini:gemini-flash-lite-latest");
    const m = await messages.insert({ threadId: t.id, role: "assistant", text: "ok" });
    expect(m.model).toBeNull();
    const r = await messages.insert({
      threadId: t.id,
      role: "assistant",
      text: "ok",
      model: "groq:llama-3.3-70b-versatile",
    });
    expect(r.model).toBe("groq:llama-3.3-70b-versatile");

    const s = await settings.insert({
      key: "agent.model",
      valueJson: '"gemini:gemini-flash-latest"',
    });
    expect((await settings.get(s.id))?.valueJson).toBe('"gemini:gemini-flash-latest"');
  });
});
