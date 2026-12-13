# Нотатки: finance-db-node

## Рішення

- Міграції вбудовуються як сирий SQL (`MIGRATION_SQL: Record<name, sql>`) у `packages/db/src/migrations.gen.ts`; розбиття по `--> statement-breakpoint` лишилось у `migrate.ts` (`splitStatements`) — поведінка ідентична попередній. Причина: `import.meta.glob` працює лише у Vite, а CLI (tsx/esbuild) — ні.
- Генератор `scripts/embed-migrations.mjs` після запису форматує файл через `biome format`, тож закомічений файл проходить `biome check`. Скрипт `generate` = `drizzle-kit generate && embed`; є окремий `pnpm --filter @study/db embed`.
- Публічний API: новий експорт пакета `@study/db/node` (той самий `testing/nodeExecutor.ts`, `./testing` лишився для сумісності). `index.ts` його не реекспортує — `node:sqlite` не тягнеться в браузерний бандл.
- `apps/cli/package.json`: додано залежність `@study/db: workspace:*` (поза `scope.write`, але дозволено нотаткою картки — без неї останній крок `check` не резолвить пакет); `pnpm-lock.yaml` оновлено `pnpm install`.

## Перевірити власнику

- `node:sqlite` у Node 22 видає ExperimentalWarning; для CLI `life finance` (F4) може знадобитись `--no-warnings` або Node ≥ 24 — вирішити в F4.
