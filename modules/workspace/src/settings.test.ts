import { Registry } from "@study/commands";
import { openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import { type WorkspaceCtx, type WorkspaceSettings, workspaceCommands } from "./index";

describe("ws.settings", () => {
  it("keeps one row for the evening time and rejects a wrong one", async () => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc" });
    const ctx: WorkspaceCtx = { store, now: () => new Date() };
    const registry = new Registry(workspaceCommands);
    const run = async (id: string, input: unknown): Promise<WorkspaceSettings> => {
      const r = await registry.invoke(id, input, ctx, { caller: "user" });
      if (r.status !== "done") throw new Error("not done");
      return r.output as WorkspaceSettings;
    };
    const get = () => run("ws.settings.get", {});
    expect(await get()).toEqual({ eveningTime: null });
    await run("ws.settings.set", { eveningTime: "22:15" });
    await run("ws.settings.set", { eveningTime: "20:00" });
    expect(await get()).toEqual({ eveningTime: "20:00" });
    expect(await store.db.select().from(schema.wsSetting)).toHaveLength(1);
    await expect(run("ws.settings.set", { eveningTime: "25:00" })).rejects.toThrow();
  });
});
