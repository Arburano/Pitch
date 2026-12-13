# Звіт: finance-schema

## Що зроблено

- У `schema.ts` додано `fin_account`, `fin_category`, `fin_tx`, `fin_subscription`, `fin_budget`, `fin_holding`, `fin_setting` (з `syncColumns`) і локальну `fin_market_cache`.
- Сім синхронізованих таблиць зареєстровано в `SYNCED_TABLES` як `lww`.
- Міграцію `0004_many_speedball.sql` і `migrations.gen.ts` згенеровано через `pnpm --filter @study/db generate`.
- `finance.test.ts` перевіряє реєстр, insert/update/remove через `createRepository` (rev, `sync_outbox`, `is_deleted`) і значення за замовчуванням.
- `docs/ARCHITECTURE.md` §4 описує Finance-таблиці та `fin_market_cache`.

## Відхилення від картки

Немає. Ім'я міграції дав drizzle-kit (`0004_many_speedball`), воно підпадає під `0004_*`.

## Що не зроблено / ризики

`gas-connector` не змінювався (нові колонки він додає сам). Рядок «Реалізовано на етапі 0» в §4 не оновлено.

## Як перевірити вручну

`cd packages/db && pnpm vitest run`

## Питання до оркестратора

Немає.
