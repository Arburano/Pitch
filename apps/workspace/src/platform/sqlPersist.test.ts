import initSqlJs from "sql.js";
import { describe, expect, it } from "vitest";
import { createPersistedSql, type DbSnapshotStore } from "./sqlPersist";

async function harness(opts: { readOnly?: boolean } = {}) {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const saves: Uint8Array[] = [];
  const store: DbSnapshotStore = {
    load: async () => saves.at(-1) ?? null,
    save: async (b) => {
      saves.push(b);
    },
  };
  const sql = createPersistedSql(db, store, { delayMs: 10_000, ...opts });
  const run = (q: string) => sql.executor.execute({ sql: q, params: [], method: "run" });
  const all = async (q: string) =>
    (await sql.executor.execute({ sql: q, params: [], method: "all" })).rows;
  await run("CREATE TABLE p (id INTEGER PRIMARY KEY)");
  await run("CREATE TABLE c (id INTEGER PRIMARY KEY, p INTEGER REFERENCES p(id))");
  return { SQL, sql, saves, run, all };
}

describe("createPersistedSql", () => {
  it("flush() writes the pending save and keeps foreign keys on after export()", async () => {
    const h = await harness();
    await h.run("INSERT INTO p VALUES (1)");
    expect(h.saves).toHaveLength(0);
    await h.sql.flush();
    expect(h.saves).toHaveLength(1);
    expect(await h.all("PRAGMA foreign_keys")).toEqual([[1]]);
    await expect(h.run("INSERT INTO c VALUES (1, 99)")).rejects.toThrow(/FOREIGN KEY/);
    const copy = new h.SQL.Database(h.saves[0]);
    expect(copy.exec("SELECT count(*) FROM p")[0]?.values).toEqual([[1]]);
  });

  it("transaction() is all-or-nothing and saves only after COMMIT", async () => {
    const h = await harness();
    await expect(
      h.sql.transaction(async () => {
        await h.run("INSERT INTO p VALUES (1)");
        await h.sql.executor.batch([
          { sql: "INSERT INTO p VALUES (2)", params: [], method: "run" },
        ]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await h.all("SELECT count(*) FROM p")).toEqual([[0]]);
    await h.sql.transaction(async () => {
      await h.run("INSERT INTO p VALUES (3)");
      await h.sql.flush(); // не зберігає посеред транзакції
      expect(h.saves).toHaveLength(0);
    });
    expect(h.saves).toHaveLength(1);
  });

  it("batch() rolls back only itself", async () => {
    const h = await harness();
    await h.run("INSERT INTO p VALUES (1)");
    await expect(
      h.sql.executor.batch([
        { sql: "INSERT INTO p VALUES (2)", params: [], method: "run" },
        { sql: "INSERT INTO p VALUES (1)", params: [], method: "run" },
      ]),
    ).rejects.toThrow();
    expect(await h.all("SELECT id FROM p")).toEqual([[1]]);
  });

  it("read-only never saves", async () => {
    const h = await harness({ readOnly: true });
    await h.run("INSERT INTO p VALUES (1)");
    await h.sql.flush();
    expect(h.saves).toHaveLength(0);
  });
});
