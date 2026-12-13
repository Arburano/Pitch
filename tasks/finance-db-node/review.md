PASS

Проблем немає. Перевірено: verify PASS (check exit 0); перегенерація migrations.gen.ts ідентична закоміченій; MIGRATION_SQL == migrations/*.sql, порядок і розбиття по statement-breakpoint покриті тестом; `pnpm --filter @study/app build` успішний, міграції (0003_dictionary) у бандлі, node:sqlite/node:fs у бандлі немає; `generate` = drizzle-kit generate && embed; `@study/db/node` + migrate() у apps/cli застосовує 4 міграції.
