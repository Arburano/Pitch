# workspace-timer-core — звіт

Результат: PASS (`node scripts/task.mjs verify workspace-timer-core`: 15 файлів, 0 поза scope, check exit 0).

## Зроблено
- `packages/db`: таблиця `ws_time_entry` (LWW) у `schema.ts`, запис у `SYNCED_TABLES`, міграція `0006_unusual_manta.sql` + snapshot/journal + `migrations.gen.ts`; тест у `workspace.test.ts`.
- `modules/workspace/src/timer.ts`: `ws.timer.start|pause|resume|stop|current|list|delete|add` (мутуючі — `mutates: true`), чисті `elapsedMs` / `clippedMs`.
- `review.ts`: `focus[]` отримав `minutes` (обрізання межами місцевого періоду, DST-безпечно), `done` збережено, додано `focusMinutes`; сортування за `minutes`, потім `done`.
- Тести: `timer.test.ts` (пауза/відновлення, зупинка на паузі, overrun, два пристрої, північ, межі періоду, DST), оновлено `commands.test.ts`.
- Документація: ARCHITECTURE §4, PLAN.md рішення 5.

## Рішення, що варто знати
- `start` зупиняє лише активні записи цього пристрою (`deviceId`); чужі не чіпає, `current` бере найновіший за `started_at`, віддає `otherActive`.
- Запис, що перетинає межу періоду: активний час ділиться пропорційно настінному часу в межах (паузи зберігаються лише сумарно).
- Час у таблиці — UTC ISO-рядки (`started_at`, `ended_at`, `paused_at`), `paused_ms` — мс.
- `apps/workspace` не змінювався; typecheck проходить (старе поле `done` лишилось).
