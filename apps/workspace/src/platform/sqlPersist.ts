import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";
import type { Database, SqlValue } from "sql.js";

/** Копія бази між запусками (IndexedDB у браузері, пам'ять у тестах). */
export interface DbSnapshotStore {
  /** `null` — збереженої бази немає; помилка читання — виняток (не плутати з «немає»). */
  load(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<void>;
}

export interface PersistedSql {
  executor: SqlExecutor;
  /** Записати відкладене збереження зараз (pagehide, тести). */
  flush(): Promise<void>;
  /**
   * Атомарний блок із кількох команд: BEGIN … COMMIT, збереження — лише після COMMIT.
   * Пакети (`batch`) всередині стають SAVEPOINT-ами.
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}

const PRAGMAS = "PRAGMA foreign_keys = ON";

/**
 * Виконавець SQL поверх sql.js із відкладеним збереженням (`delayMs` після останнього запису).
 * `readOnly` — нічого не зберігає (друга вкладка: змін у пам'яті ніхто не побачить).
 */
export function createPersistedSql(
  db: Database,
  store: DbSnapshotStore | null,
  opts: { delayMs?: number; readOnly?: boolean } = {},
): PersistedSql {
  const delay = opts.delayMs ?? 150;
  db.run(PRAGMAS);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inTx = 0;
  let dirty = false;
  let writing: Promise<void> = Promise.resolve();

  const writeNow = (): Promise<void> => {
    if (!store || opts.readOnly || !dirty || inTx) return writing;
    dirty = false;
    const bytes = db.export();
    // sql.js export() закриває й перевідкриває базу — PRAGMA скидаються.
    db.run(PRAGMAS);
    writing = writing
      .then(() => store.save(bytes))
      .catch((e: unknown) => {
        dirty = true;
        console.error("workspace: could not save the database", e);
      });
    return writing;
  };

  const schedule = () => {
    dirty = true;
    if (inTx || !store || opts.readOnly) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void writeNow();
    }, delay);
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    return writeNow();
  };

  const run = (q: SqlQuery): SqlResult => {
    const params = q.params.map((p) => (typeof p === "boolean" ? Number(p) : p)) as SqlValue[];
    if (q.method === "run") {
      db.run(q.sql, params);
      return { rows: [] };
    }
    const stmt = db.prepare(q.sql, params);
    const rows: unknown[][] = [];
    try {
      while (stmt.step()) {
        rows.push(stmt.get());
        if (q.method === "get") break;
      }
    } finally {
      stmt.free();
    }
    return { rows };
  };

  let sp = 0;
  const executor: SqlExecutor = {
    async execute(q) {
      const r = run(q);
      if (q.method === "run") schedule();
      return r;
    },
    async batch(queries) {
      // SAVEPOINT працює і як окрема транзакція, і всередині `transaction()`.
      const name = `b${++sp}`;
      db.run(`SAVEPOINT ${name}`);
      try {
        const results = queries.map(run);
        db.run(`RELEASE ${name}`);
        schedule();
        return results;
      } catch (e) {
        db.run(`ROLLBACK TO ${name}`);
        db.run(`RELEASE ${name}`);
        throw e;
      }
    },
  };

  return {
    executor,
    flush,
    async transaction(fn) {
      if (inTx) throw new Error("Nested transaction() is not supported");
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      db.run("BEGIN");
      inTx = 1;
      try {
        const out = await fn();
        db.run("COMMIT");
        inTx = 0;
        dirty = true;
        await writeNow();
        return out;
      } catch (e) {
        db.run("ROLLBACK");
        inTx = 0;
        // Записи до блоку могли ще не потрапити в копію — зберегти їх, як звичайно.
        if (dirty) schedule();
        throw e;
      }
    },
  };
}
