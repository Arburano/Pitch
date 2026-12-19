# Звіт: workspace-proactive-plan

## Що зроблено

- `docs/workspace/PROACTIVE.md` — план W8: 32 нумеровані рішення (шаблон дня, детермінований планувальник `planDay`, роль LLM, сигнали T1–T6 і стани busy/idle/unknown, правила підказок, ранковий план, зміни протягом дня, порівняння 4 варіантів роботи без сервера з вибором (i) + запобіжники Kotlin, `state.json` v2, канали/дії, збої, батарея, ПК, `agent.ask`, селектор моделі, задачі як markdown A vs B з точним форматом `Задачі.md`, межа Sport), модель даних, команди, етапи W8a–W8i, перелік макетів, 10 питань власнику.
- `docs/workspace/SCREENS.md` — нові §20–26 (Шаблон дня, План дня, Задача в плані, Питання агента, Модель агента, Проактивність + сповіщення W8, Задачі.md), D5 у розділі ПК, перемикач «Список / План дня» в §1.
- `docs/ECOSYSTEM.md` — межа Sport ↔ Workspace (read-only `sp_*`, трансляція тренування), рядок даних Workspace, посилання на PROACTIVE.md.
- `design/workspace/` — 14 нових кадрів у стилі v3: телефон 25–32 (+31б), шторка N1–N4, ПК D5; генератор `w8.mjs` (розділ між маркерами), стилі W8 у `workspace.css` (лише токени), `shots.mjs`, PNG у `shots/`, README.
- Знімки переглянуто; виправлено переповнення таймлайна, колізії класів (`.st`, `.top`, `.nt`, `.nx`), обрізані налаштування (розділено на 31/31б), масштаб таймлайна D5.

## Відхилення від картки

Немає. Додатково: `design/workspace/w8.mjs` і `shots.mjs` (генератор розділу й знімки — у межах `design/workspace/**`), екран 31б.

## Що не зроблено / ризики

- Код не змінювався (за карткою). Трансляція `WORKOUT` потребує зміни в `apps/sport` — винесено в W8g як окрему картку Sport.
- Синтаксис Obsidian Tasks для часу (`⏰ HH:MM`) — не стандарт Tasks, лишається частиною опису; перевірити в Obsidian.
- Перелік безкоштовних моделей Gemini/Groq може змінитися — тому allowlist-шаблон + запасний список.

## Як перевірити вручну

- Відкрити `design/workspace/index.html` у браузері, прокрутити до розділу «W8»; або `node design/workspace/w8.mjs && NODE_PATH=/opt/node-tools/node_modules ONLY=25,27,N1,D5 node design/workspace/shots.mjs`.
- `node scripts/task.mjs verify workspace-proactive-plan`.

## Питання до оркестратора

Питання власнику — в кінці `docs/workspace/PROACTIVE.md` (10 шт.) і «Перевірити власнику» в `tasks/workspace-proactive-plan/notes.md`.
