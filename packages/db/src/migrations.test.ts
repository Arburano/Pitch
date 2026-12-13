import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, splitStatements } from "./migrate";
import { MIGRATION_SQL } from "./migrations.gen";

const dir = join(import.meta.dirname, "../migrations");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort((a, b) => a.localeCompare(b));

describe("embedded migrations", () => {
  it("migrations.gen.ts matches migrations/*.sql (run `pnpm --filter @study/db embed`)", () => {
    const onDisk = Object.fromEntries(
      files.map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(dir, f), "utf8")]),
    );
    expect(MIGRATION_SQL).toEqual(onDisk);
  });

  it("MIGRATIONS are sorted and split on statement-breakpoint", () => {
    expect(MIGRATIONS.map((m) => m.name)).toEqual(files.map((f) => f.replace(/\.sql$/, "")));
    for (const m of MIGRATIONS) {
      expect(m.statements).toEqual(splitStatements(MIGRATION_SQL[m.name] ?? ""));
      expect(m.statements.length).toBeGreaterThan(0);
      expect(m.statements.every((s) => !s.includes("statement-breakpoint"))).toBe(true);
    }
  });
});
