# sport-schema — звіт

## Зроблено

- `packages/db/src/schema.ts`: розділ «Sport» — `sp_exercise`, `sp_plan`, `sp_plan_day`, `sp_plan_item`, `sp_workout`, `sp_set`, `sp_body_metric`, `sp_photo`, `sp_setting` з `...syncColumns()`; вага — ціле `load_g`/`bodyweight_g`/`increment_g`, `value_int`, JSON як текст, enum-и за PLAN.md. Індекси: `sp_workout(local_date)`, `sp_workout(plan_id)`, `sp_set(workout_id)`, `sp_set(exercise_key)`, `sp_plan_day(plan_id)`, `sp_plan_item(day_id)`, `sp_body_metric(kind, local_date)`, плюс `sp_exercise(key)`, `sp_plan(status)`, `sp_photo(local_date)`.
- Міграція `packages/db/migrations/0008_needy_deadpool.sql` (+ `meta/0008_snapshot.json`, `_journal.json`, `src/migrations.gen.ts` через `pnpm --filter @study/db generate`). Старі міграції не змінені.
- `packages/db/src/tables.ts`: усі `sp_*` у `SYNCED_TABLES`; `sp_body_metric` — `append`, решта — `lww`.
- `services/gas-connector/src/core.ts`: `sp_body_metric` в `APPEND_ONLY`; тест у `core.test.ts` (метрика не перезаписується, `sp_set` — LWW).
- `packages/db/src/sport.test.ts` (7 тестів): реєстрація, одна міграція створює всі `sp_*`, insert з типовими значеннями / update з новим rev / мʼяке видалення, дерево плану з JSON і `source_text`, підходи в грамах (225 lb = 102 058 г) і правка опечатки, append-only метрики, фото й налаштування з власним id; рядки outbox перевірено.
- `docs/ARCHITECTURE.md` §4 — розділ «Sport», список append-only у §5; `docs/sport/PLAN.md` — абзац про міграцію 0008 і уточнення типів.

## Перевірка

- check картки: biome OK, `@study/db typecheck` OK, `packages/db` vitest 42/42, `gas-connector` vitest 14/14.
- `pnpm test` — 130 файлів, 1299 тестів, усі пройшли (Finance, Workspace теж).
- `pnpm typecheck` — OK. `pnpm lint` — FAIL лише на `docs/sport/SCREENS.md` (формат, файл поза scope, не змінювався цією задачею).

## Відхилення

- Додаткові індекси (див. вище) і уточнені типові значення — описані в `notes.md` («Рішення»).
