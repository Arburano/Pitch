import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import type { SqlExecutor, SqlQuery, SqlResult } from "@study/db";

/** Немає `node:sqlite` (старий Node) — пояснення замість ERR_UNKNOWN_BUILTIN_MODULE. */
export class SqliteUnavailableError extends Error {
  override name = "SqliteUnavailableError";
}

type SqliteModule = { DatabaseSync: typeof DatabaseSync };

/**
 * Вантажить `node:sqlite` через `require` у момент виклику. Статичний `import` (як у
 * `@study/db/node`) esbuild підіймає на верх `dist/life.mjs`, і тоді на старому Node падала б
 * кожна команда `life`, а на Node 22 кожна друкувала б ExperimentalWarning.
 */
export function loadSqlite(): SqliteModule {
  // Приглушуємо лише попередження про експериментальний SQLite (Node 22), решту — ні.
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning.message;
    if (/SQLite is an experimental feature/.test(text)) return;
    (emit as (...a: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return createRequire(import.meta.url)("node:sqlite") as SqliteModule;
  } catch {
    throw new SqliteUnavailableError(
      `Finance needs Node.js with built-in SQLite (node:sqlite: Node 22.13+ or 24+); this is ${process.version}.`,
    );
  } finally {
    process.emitWarning = emit;
  }
}

/**
 * SqlExecutor над файлом SQLite — та сама поведінка, що й `createNodeExecutor` з `@study/db/node`
 * (boolean → 0/1, рядки масивами, `batch` в одній транзакції), але без статичного імпорту.
 */
export function createSqliteExecutor(path: string): SqlExecutor & { close(): void } {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  // Другий процес `life` чекає на блокування, а не падає одразу.
  db.exec("PRAGMA busy_timeout = 5000");

  const run = (q: SqlQuery): SqlResult => {
    const stmt = db.prepare(q.sql);
    const params = q.params.map((p) => (typeof p === "boolean" ? Number(p) : p)) as never[];
    if (q.method === "run") {
      stmt.run(...params);
      return { rows: [] };
    }
    stmt.setReturnArrays(true);
    const rows = stmt.all(...params) as unknown as unknown[][];
    return { rows: q.method === "get" ? rows.slice(0, 1) : rows };
  };

  return {
    async execute(q) {
      return run(q);
    },
    async batch(queries) {
      db.exec("BEGIN");
      try {
        const results = queries.map(run);
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => db.close(),
  };
}
