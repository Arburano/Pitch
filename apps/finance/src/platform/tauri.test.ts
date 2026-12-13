import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let failNext: string | null = null;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: { query?: { sql: string }; queries?: unknown[] }) => {
    const sql = cmd === "db_execute" ? (args.query?.sql ?? "") : `batch(${args.queries?.length})`;
    calls.push(sql);
    if (failNext && sql === failNext) {
      failNext = null;
      throw "cannot start a transaction within a transaction";
    }
    return cmd === "db_execute" ? { rows: [] } : [];
  },
  isTauri: () => true,
}));

const { tauriPlatform } = await import("./tauri");

describe("tauriPlatform.openSql", () => {
  beforeEach(() => {
    calls.length = 0;
    failNext = null;
  });

  it("is writable and wraps transaction() in BEGIN IMMEDIATE … COMMIT", async () => {
    const sql = await tauriPlatform.openSql();
    expect(sql.readOnly).toBe(false);
    const out = await sql.transaction(async () => {
      await sql.executor.batch([{ sql: "INSERT 1", params: [], method: "run" }]);
      return 7;
    });
    expect(out).toBe(7);
    expect(calls).toEqual(["BEGIN IMMEDIATE", "batch(1)", "COMMIT"]);
  });

  it("rolls back on error", async () => {
    const sql = await tauriPlatform.openSql();
    await expect(
      sql.transaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(calls).toEqual(["BEGIN IMMEDIATE", "ROLLBACK"]);
  });

  it("rolls back a transaction left open by a previous page, then begins", async () => {
    const sql = await tauriPlatform.openSql();
    failNext = "BEGIN IMMEDIATE";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await sql.transaction(async () => undefined);
    expect(calls).toEqual(["BEGIN IMMEDIATE", "ROLLBACK", "BEGIN IMMEDIATE", "COMMIT"]);
  });
});
