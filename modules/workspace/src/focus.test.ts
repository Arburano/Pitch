import { Registry } from "@study/commands";
import { getMeta, openStore, pendingCount, setMeta } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import { type FocusSettings, type WorkspaceCtx, workspaceCommands } from "./index";

const KEY = "ws.focus.settings";

async function harness() {
  const store = await openStore(createNodeExecutor(), { deviceKind: "android" });
  const ctx: WorkspaceCtx = { store, now: () => new Date(), timeZone: "Europe/Kyiv" };
  const registry = new Registry(workspaceCommands);
  const run = async (id: string, input: unknown = {}): Promise<FocusSettings> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error("not done");
    return r.output as FocusSettings;
  };
  return { store, ctx, registry, run };
}

describe("ws.focus.*", () => {
  it("is off with no apps until the owner confirms them; never synced", async () => {
    const h = await harness();
    const before = await pendingCount(h.store);
    expect(await h.run("ws.focus.get")).toEqual({ mode: "off", apps: null });
    expect(await h.run("ws.focus.set", { mode: "block" })).toEqual({ mode: "block", apps: null });
    expect(await h.run("ws.focus.set", { apps: ["a.b", "a.b", "c.d"] })).toEqual({
      mode: "block",
      apps: ["a.b", "c.d"],
    });
    expect(await h.run("ws.focus.get")).toEqual({ mode: "block", apps: ["a.b", "c.d"] });
    expect(await pendingCount(h.store)).toBe(before);
  });

  it("drops apps that must never be blocked", async () => {
    const h = await harness();
    const apps = ["com.android.settings", "app.lifeos.workspace", "com.google.android.youtube"];
    expect((await h.run("ws.focus.set", { apps })).apps).toEqual(["com.google.android.youtube"]);
  });

  it("a damaged record means off", async () => {
    const h = await harness();
    for (const raw of ["{", "[]", '{"mode":"all","apps":7}']) {
      await setMeta(h.store.db, KEY, raw);
      expect(await h.run("ws.focus.get")).toEqual({ mode: "off", apps: null });
    }
  });

  it("is forbidden to the agent even with a confirmation", async () => {
    const h = await harness();
    for (const [id, input] of [
      ["ws.focus.get", {}],
      ["ws.focus.set", { mode: "off" }],
    ] as const) {
      const call = h.registry.invoke(id, input, h.ctx, { caller: "agent", confirmed: true });
      await expect(call).rejects.toThrow(/not available to the agent/);
    }
    expect(await getMeta(h.store.db, KEY)).toBeNull();
  });
});
