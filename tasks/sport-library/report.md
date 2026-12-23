# sport-library — звіт

## Зроблено

- `scripts/build-exercises.mjs` завантажує закріплений `dist/exercises.json` з free-exercise-db: спершу jsDelivr за комітом, запасний варіант — raw.githubusercontent. Можна взяти й локальну копію через `--input <file>`. Скрипт перевіряє sha256 і розбирає дані лише як JSON. Кожен запис валідується, невідомий мʼяз чи значення обладнання/категорії зупиняє збірку з помилкою. Поле `images` відкидається.
  - Версія: тег `v1.1.0`, коміт `583f22e9361376e76762d4bb95129254717a6cb5`, sha256 `11a126919fd0778c7fc9b696ecee9f003876bd854f830d9def5fe02727884755`, ліцензія Unlicense.
- `modules/sport/data/exercises.json` — 887 вправ у формі `{ key: "fedb:<id>", name, force, level, mechanic, equipment, category, primary, secondary, mode }`, ≈ 270 КБ. За режимом: reps 721, time 156, distance 10.
- `modules/sport/data/instructions.json` — англійські інструкції у форматі `{ key: string[] }` для ліниво завантаження. Два порожні рядки з джерела відкинуто.
- Мʼязи: chest→chest, lats і middle back→lats, traps і neck→traps, lower back→lowerback, shoulders→delts, biceps, triceps, forearms, abdominals→abs, quadriceps→quads, hamstrings, glutes і abductors→glutes, adductors, calves. `obliques` бібліотека не видає. Якщо група вже є в `primary`, з `secondary` її прибрано.
- `modules/sport/data/uk.json` — власні `name_uk`, `cue_uk` і `aliases` для 218 вправ (жими, присідання, тяги, підтягування, згинання й розгинання рук, випади, жим ногами, литки, прес, кардіо). Скрипт перевіряє, що всі ключі існують у джерелі.
- `modules/sport/data/LICENSE-free-exercise-db.md` описує джерело, ліцензію й версію і прямо каже, що фото не включені.
- `modules/sport/src/logic/library.ts` містить `MUSCLE_GROUPS`, `EQUIPMENT`, типи `withUk`, `normalizeText`, `matchScore` і `searchExercises`. Порядок результатів: точний збіг > префікс > початок слова > підрядок > слова врозкид. Пошук ігнорує регістр, діакритику й апострофи. Фільтри — за мʼязом (основні або разом із допоміжними) і за обладнанням, є `limit`. `src/index.ts` реекспортує цей модуль.
- Додано `modules/sport/package.json` (`@study/sport-module` зі скриптами `typecheck` і `test`), `tsconfig.json` і `vitest.config.ts`. Запис у `pnpm-lock.yaml` — `modules/sport: {}`.
- У «Команди» в `AGENTS.md` додано `node scripts/build-exercises.mjs` і тести модуля.

## Перевірки

- Команда check з картки: PASS (887 вправ, 218 українських назв, typecheck OK, vitest 12/12).
- `pnpm lint`: OK. `pnpm test`: 131 файл і 1311 тестів пройшли.
- `node scripts/task.mjs verify sport-library`: check проходить з кодом 0, але verify повертає FAIL через 12 файлів поза scope: `packages/db/**`, `services/gas-connector/**`, `docs/ARCHITECTURE.md` і `docs/sport/*`. Це зміни паралельної задачі sport-schema, я їх не торкався.

## Відхилення

- Українських назв 218 замість ~150, бо охоплено й тренажерні та кардіо-варіанти.
- Згенеровані JSON записано у форматі Biome, а не однорядково, щоб проходив `biome check modules/sport` з картки. Причину записано в notes.md.
- `vitest.config.ts` у корені не змінювався: `modules/*` там уже є.
- Рішення й пункти для власника — у `tasks/sport-library/notes.md`.
