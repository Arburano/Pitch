import type { SqlExecutor } from "./executor";
import { MIGRATION_SQL } from "./migrations.gen";

export interface Migration {
  name: string;
  statements: string[];
}

/** Ділить SQL-файл drizzle-kit на окремі інструкції. */
export function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
}

// Міграції drizzle-kit вбудовані як текст у migrations.gen.ts (scripts/embed-migrations.mjs),
// щоб пакет працював і у Vite, і в Node/tsx/esbuild.
export const MIGRATIONS: Migration[] = Object.entries(MIGRATION_SQL)
  .map(([name, sql]) => ({ name, statements: splitStatements(sql) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Застосовує нові міграції по одній, кожну — атомарно. Повертає імена застосованих. */
export async function migrate(
  executor: SqlExecutor,
  migrations: Migration[] = MIGRATIONS,
): Promise<string[]> {
  await executor.execute({
    sql: "CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
    params: [],
    method: "run",
  });
  const { rows } = await executor.execute({
    sql: "SELECT name FROM _migrations",
    params: [],
    method: "all",
  });
  const done = new Set(rows.map((r) => String(r[0])));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    await executor.batch([
      ...m.statements.map((sql) => ({ sql, params: [], method: "run" as const })),
      {
        sql: "INSERT INTO _migrations (name, applied_at) VALUES (?, ?)",
        params: [m.name, Date.now()],
        method: "run",
      },
    ]);
    applied.push(m.name);
  }
  return applied;
}
