import { Registry } from "@study/commands";
import { openStore } from "@study/db";
import {
  type UsageDay,
  type UsageSettingsView,
  type WorkspaceCtx,
  workspaceCommands,
} from "@study/workspace-module";
import initSqlJs from "sql.js";
import { describe, expect, it } from "vitest";
import { createFakeUsage } from "../platform/mockUsage";
import { createPersistedSql } from "../platform/sqlPersist";
import { createTauriUsage, UsageNotGrantedError } from "../platform/usage";
import { FIRST_IMPORT_MS, UsageSync } from "./usageSync";

const HOUR = 3_600_000;

async function setup(mode: Parameters<typeof createFakeUsage>[0], canWrite = true) {
  const SQL = await initSqlJs();
  const sql = createPersistedSql(new SQL.Database(), {
    load: async () => null,
    save: async () => {},
  });
  let now = Date.UTC(2026, 11, 21, 20);
  const store = await openStore(sql.executor, { deviceKind: "test" });
  const ctx: WorkspaceCtx = { store, now: () => new Date(now) };
  const registry = new Registry(workspaceCommands);
  const calls: string[] = [];
  const run = async <T>(id: string, input: unknown = {}): Promise<T> => {
    calls.push(id);
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(id);
    return r.output as T;
  };
  const host = createFakeUsage(mode);
  const asked: [number, number][] = [];
  const read = host.sessions;
  host.sessions = (a, b) => {
    asked.push([a, b]);
    return read(a, b);
  };
  const sync = new UsageSync({ host, run, now: () => now, canWrite });
  return { sync, host, run, calls, asked, tick: (ms: number) => (now += ms), now: () => now };
}

describe("UsageSync", () => {
  it("imports the first week, then only what is new; parallel calls share one import", async () => {
    const h = await setup("granted");
    await Promise.all([h.sync.sync(), h.sync.sync(), h.sync.sync()]);
    expect(h.asked).toEqual([[h.now() - FIRST_IMPORT_MS, h.now()]]);
    expect(h.sync.get()).toMatchObject({ access: "granted", error: null, imports: 1 });
    expect((await h.run<UsageDay>("ws.usage.day", { date: "2026-12-20" })).minutes).toBeGreaterThan(
      60,
    );
    const before = h.now();
    h.tick(HOUR);
    await h.sync.sync();
    expect(h.asked[1]).toEqual([before, before + HOUR]);
  });

  it("without access imports nothing, then picks it up after the owner grants it", async () => {
    const h = await setup("denied");
    await h.sync.sync();
    expect(h.sync.get()).toMatchObject({ access: "denied", imports: 0 });
    expect(h.calls).not.toContain("ws.usage.import");
    await h.sync.openSettings();
    await h.sync.sync();
    expect(h.sync.get()).toMatchObject({ access: "granted", imports: 1 });
  });

  it("keeps the error for the screen and clears it after a good import", async () => {
    const h = await setup("error");
    await h.sync.sync();
    expect(h.sync.get()).toMatchObject({ error: "sessions failed: demo error", syncing: false });
    h.host.mode = "granted";
    await h.sync.sync();
    expect(h.sync.get().error).toBeNull();
  });

  it("does not write on a PC or in a read-only tab", async () => {
    const pc = await setup("unsupported");
    await pc.sync.sync();
    expect(pc.sync.get().access).toBe("unsupported");
    const ro = await setup("granted", false);
    await ro.sync.sync();
    expect(ro.sync.get()).toMatchObject({ access: "granted", imports: 0 });
    expect([...pc.calls, ...ro.calls]).toEqual([]);
  });

  it("applies the retention even after access is taken away, without inventing empty days", async () => {
    const h = await setup("granted");
    await h.sync.sync();
    h.host.mode = "denied";
    h.tick(200 * 24 * HOUR);
    await h.sync.sync();
    const day = await h.run<UsageDay>("ws.usage.day", { date: "2026-12-20" });
    expect([day.sessions.length, day.state]).toEqual([0, "none"]);
    expect((await h.run<UsageSettingsView>("ws.usage.settings.get")).importedToMs).toBeNull();
  });
});

describe("createTauriUsage", () => {
  it("turns plugin rejections into errors with a readable message", async () => {
    const fail = (e: unknown) => createTauriUsage(() => Promise.reject(e)).sessions(0, 1);
    await expect(fail({ code: "not_granted", message: "x" })).rejects.toThrow(UsageNotGrantedError);
    await expect(fail({ message: "sessions failed: X" })).rejects.toThrow("sessions failed: X");
    await expect(fail("plugin not found")).rejects.toThrow("plugin not found");
  });

  it("calls the plugin commands by their names", async () => {
    const calls: unknown[] = [];
    const host = createTauriUsage(async (cmd, args) => {
      calls.push([cmd, args]);
      return { opened: true } as never;
    });
    await host.openSettings();
    await host.sessions(1, 2);
    expect(calls).toEqual([
      ["plugin:lifeos-usage|open_settings", undefined],
      ["plugin:lifeos-usage|sessions", { fromMs: 1, toMs: 2 }],
    ]);
  });
});
