# Звіт: finance-db-node

## Що зроблено

- `scripts/embed-migrations.mjs`: читає `packages/db/migrations/*.sql`, пише `packages/db/src/migrations.gen.ts` (`MIGRATION_SQL`) і форматує його biome.
- `packages/db/src/migrate.ts`: `MIGRATIONS` будується з `MIGRATION_SQL` замість `import.meta.glob`; розбиття винесено в експортовану `splitStatements` (та сама логіка).
- `packages/db/src/migrations.test.ts`: тест-сторож — згенерований файл збігається з `migrations/*.sql`, порядок і розбиття коректні.
- `packages/db/package.json`: експорт `./node` (Node-виконавець на `node:sqlite`), `generate` тепер запускає й генератор, новий скрипт `embed`.
- `apps/cli/package.json` + `pnpm-lock.yaml`: залежність `@study/db`.
- `docs/finance/PLAN.md`: рішення 10 (F0).

## Відхилення від картки

`apps/cli/package.json` змінено (поза `scope.write`) — як передбачено нотаткою картки: без залежності `@study/db` не резолвиться з `apps/cli`.

## Що не зроблено / ризики

`index.ts`, `db.test.ts`, `testing/nodeExecutor.ts` не змінювались — не було потреби. Після кожної нової міграції треба запускати `generate`/`embed`, інакше впаде `migrations.test.ts` (так і задумано).

## Як перевірити вручну

Рядок `check` з картки; додатково `cd apps/cli && node --import tsx -e "const n=await import('@study/db/node');const db=await import('@study/db');console.log(await db.migrate(n.createNodeExecutor()))"` — друкує 4 міграції.

## Питання до оркестратора

немає
