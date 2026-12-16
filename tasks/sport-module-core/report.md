# Звіт: sport-module-core (S3)

## Зроблено

`modules/sport` (`@study/sport-module`) за зразком Finance: контекст `SportCtx { store, now, timeZone?, library? }`, запис лише через `createRepository` (sp_*), читання — Drizzle/репозиторії.

**Команди (32):** `sport.setup`; `settings.get/set`; `exercise.search/get/add/update/alias.add/archive`; `plan.list/get/active/activate/update/archive`, `plan.day.update`, `plan.item.add/update/move/delete`; `workout.today/start/get/list/finish/abandon/skip/reschedule`; `set.log/update/delete/suggest`. Імпорт/шаблон/стартові плани — не робились (S4); замість цього експортована функція `createPlan(ctx, draft)`.

**Чиста логіка `src/logic/*` (без БД):**
- `units` — кг/lb ↔ цілі грами, соті частки одиниці, кроки округлення;
- `e1rm` — Еплі+RIR, Бжицкі, межа ≤ 12, обернена `loadForTarget`;
- `sets` — робочі підходи, вага тіла, обсяг;
- `prs` — `detectSetPrs` (e1RM, вага, повтори з вагою), `detectVolumePr`, `prEvents`, `exerciseBests`;
- `progression` — `suggestNext` (double/linear/rir/none, deload-тижні, failAfter, percent1rm, bodyweight), `warmupSets`;
- `plates` — `calcPlates` (жадібно на бік, найближча нижча з причиною, kg/lb точно);
- `muscles` — `setsPerMuscle` (1 / 0,5), `heatLevel`, `muscleHeat` (відновлення ≥ N за 48 год);
- `consistency` — `consistency` (≥ 75 %, серії), `bucketWeeks`;
- `schedule` — `blockWeek`, `resolveToday` (за днями тижня / ротація, пропущені дні, смуга тижня);
- `dates`.

Логіка для аналітики S7 експортована з `index.ts`.

## Перевірки

- `node scripts/task.mjs verify sport-module-core` — PASS (0 поза scope; біом + typecheck + vitest).
- Тести модуля: 96 = 68 нових логіки (`logic/calc|progression|analytics.test.ts`) + 16 нових команд (`commands.test.ts`, node-SQLite, як у Finance) + 12 наявних бібліотеки.
- `pnpm lint` — exit 0; `pnpm test` — 135 файлів, 1395 тестів, усі зелені.
- Інструмента покриття в репозиторії немає (`@vitest/coverage-*` не встановлено) — покриття логіки перевірене вручну за гілками, не числом.

## Відхилення

- `createPlan` — функція, не команда (у картці немає `plan.create`/`day.add`).
- `workout.reschedule { id, date }` переносить наявне тренування; пропущені дні тижня дає `today.missed`.
- `sport.settings.set units` додатково переводить типові гриф/диски/крок на нові одиниці.
- Тести — на `createNodeExecutor` (як у Finance), а не на sql.js.
- У `AGENTS.md` рядок `pnpm --filter @study/sport-module test # тести логіки Sport (пошук вправ)` застарів (тепер там і команди), але `AGENTS.md` поза scope.

Рішення й питання власнику — `tasks/sport-module-core/notes.md`; формати JSON-колонок і уточнені правила — `docs/sport/PLAN.md` «Реалізовано в S3».
