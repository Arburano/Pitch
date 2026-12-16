# sport-schema — нотатки

## Рішення

- **Міграція `0008_needy_deadpool`** (імʼя від drizzle-kit, не перейменовувалась, щоб не правити журнал вручну) створює всі 9 таблиць `sp_*`. Застосовується всіма базами (Study, Finance, Workspace), як і `fin_*`/`ws_*` — спільна схема.
- **`sp_body_metric` — `append` і в `SYNCED_TABLES`, і в `APPEND_ONLY` конектора.** Наслідок для S3/S8: репозиторій не дає `update`/`remove` (кидає `append-only`); виправлення обміру — новий рядок, актуальне значення дня — найновіший `measured_at`. Якщо знадобиться «видалити помилковий замір», це має бути окремий рядок-маркер або зміна режиму на `lww` (тоді й прибрати з `APPEND_ONLY`).
- **`sp_setting.value_json`** (як у PLAN.md), а не `value`, як у `fin_setting`.
- **Типи й типові значення**, що не були явно в PLAN.md: `units` enum `kg`/`lb` (типово `kg`); `status` плану типово `draft`; `length_weeks` типово 1; `weeks_json` типово `[]`, `progression_json` плану — `{}`; `schema_version` типово 1; `weekday` 1 (пн) … 7 (нд); `sp_plan_item.sets` обовʼязкове, `warmup_sets` типово 0; `load_json`/`progression_json` вправи плану, `increment_g` — null означає «з плану / налаштувань»; `session_rpe` — ціле 1–10; `started_at`/`ended_at`/`completed_at`/`measured_at` — мс UTC (integer). `mechanic`, `equipment`, `technique` — вільний текст без enum (значення приходять з free-exercise-db і з імпорту плану).
- **Індекси понад картку:** `sp_exercise(key)`, `sp_plan(status)`, `sp_workout(plan_id)`, `sp_photo(local_date)` — під запити «вправа за ключем», «активний план», «тренування плану», «фото за датою».

## Перевірити власнику

- Синхронізація з реальним Google Apps Script: після оновлення конектора (`pnpm --filter @study/gas-connector build` і перевикладка `Code.js`) нові аркуші `sp_*` мають зʼявитися при першому синку, `sp_body_metric` — лише дописуватися.
- `pnpm lint` падає на `docs/sport/SCREENS.md` (рядок ~201, зайвий порожній пункт списку) — файл поза scope цієї картки, помилка була до неї.
