# Звіт: workspace-model-select

## Що зроблено

- `packages/providers`: каталог моделей `models.ts`. Список Gemini береться з `GET v1beta/models`: ключ іде в заголовку, читається до 5 сторінок, лишаються лише моделі з `generateContent`. Pro, image, TTS, live, embedding тощо відкидаються. Allowlist безкоштовних flash / flash-lite / `-latest`; решта моделей іде в «експериментальні». Є вбудований запасний список `BUILTIN_CHAT_MODELS`, а також `buildCatalog`, `findModel`, `parseModelRef` і посилання `<provider>:<id>`. `GeminiModel` тепер інтерфейс `{ id, limit }`.
- `packages/providers`: додано `GroqChatLlm` (`groq.ts`) за інтерфейсом `ChatLlm`. Працює через OpenAI-сумісний `chat/completions` з `tools`. 429 обробляється через `retry-after` / `x-ratelimit-reset-requests` і лімітер `groq.<id>`. Дозволені лише моделі з allowlist `GROQ_MODELS`, які перевірені на виклик інструментів: Llama 3.3 70B, GPT-OSS 120B, Llama 3.1 8B. Тести працюють на фікстурах без мережі: `fixtures/models`, `fixtures/groq-chat`.
- `packages/db`: міграція 0009. Нова LWW-таблиця `ws_setting` (key / value_json, додана в `SYNCED_TABLES`), колонки `agent_thread.model` і `agent_message.model`. ARCHITECTURE §4 оновлено.
- `modules/agent`: нові команди `agent.models.list { refresh }`, `agent.settings.get|set`, `agent.thread.set-model`.
  - `agent.models.list` бере список з кешу на 7 днів. Якщо кеш застарів, сам пробує оновити, але не частіше разу на 10 хв. Без мережі чи ключа повертає вбудований список з `error`-видом і не кидає виняток.
  - `agent.send` бере модель за пріоритетом: розмова → глобальна → запасна, і пише `agent_message.model`.
  - Коли квоту вичерпано, рядок помилки містить `switchTo`.
  - Тексти помилок називають провайдера.
  - Хост підключається через `AgentCtx.models?: AgentModelHost`.
- `apps/workspace`, хост:
  - `HostModels`: один лімітер на всі моделі, лічильник «сьогодні N» у `localStorage`, блокування після 429. Без ключів Gemini відповідає демо-модель.
  - `groqKeyStore`. На пристрої ключ лежить у системному сховищі (`groq.key` у whitelist `secrets.rs`), у браузері — у пам'яті вкладки.
  - У Tauri http-scope додано `https://api.groq.com/*` з коментарем у capability.
- `apps/workspace`, UI:
  - Налаштування → «Модель агента» (SCREENS §24, макет 30): модель чату, фонова модель, «Список моделей» з «Оновити» і перемикачем «Експериментальні», ключі Gemini / Groq.
  - Чип моделі в шапці розмови (вкладка й права панель ПК) відкриває шторку «Модель розмови».
  - Коли квоту вичерпано, картка помилки має кнопку «Перемкнути на …»: вона перевизначає модель розмови й повторює запит.
  - Додано рядки i18n uk/en.
- `apps/workspace/e2e/screens.mjs`: новий блок `models` у 3 в'юпортах (плюс en на compact) і змінна `ONLY=<частини>`. В агентному сценарії виправлено селектор «Розмови» на `exact`: інакше він збігався з новим чипом.
- Документацію оновлено: PLAN.md (рядок W8a, рішення 14), SCREENS §24 («Реалізація (W8a)»), БОРГИ §3.
- Окремо від решти змін для коміту — частина Groq: `packages/providers/src/groq.ts` і `groq.test.ts`, `fixtures/groq-chat/`, `GROQ_*` у `models.ts`, `groqKeyStore` і Groq-гілка `HostModels`, `secrets.rs`, `capabilities/default.json`. Її можна винести в окремий коміт, хоча `models.ts` спільний.

## Відхилення від картки

- Id команди `agent.thread.set-model` замість `agent.thread.setModel`, бо `defineCommand` вимагає нижній регістр. У PROACTIVE.md назву треба виправити — файл я не чіпав.
- Замість загального `settings.set` — команди `agent.settings.get|set`: модуля `settings.*` у Workspace немає.
- Меню «⋯» у шапці розмови немає: вхід до вибору моделі розмови — сам чип моделі.
- Фонова модель лише зберігається. Використовувати її буде W8e (`ws.day.summary`).

## Що не зроблено / ризики

- `node scripts/task.mjs verify` дає FAIL лише через чужі файли паралельних задач: `modules/workspace/src/mirror*`, `modules/workspace/src/index.ts`, `modules/sport/**`, `docs/sport/PLAN.md`, `docs/workspace/PROACTIVE.md`. Сама перевірка `check` пройшла (exit 0). Моїх файлів поза scope немає.
- `pnpm lint` червоний лише через `apps/sport` (паралельна Sport-задача): форматування, a11y і 66 помилок TS у `apps/sport/src/features/plan/*`. Мої пакети чисті: biome і `tsc` для providers / agent / db / workspace.
- Groq на безкоштовному тарифі має ліміт токенів на хвилину. Повний набір інструментів агента може його перевищувати («Request too large»). Перевірити це можна лише з ключем (БОРГИ).
- Ліміти для моделей з API, яких немає у вбудованому списку, — оцінка за сімейством. Справжні ліміти Gemini можуть відрізнятися.

## Як перевірити вручну

- Запустити `pnpm --filter @study/workspace build && pnpm --filter @study/workspace preview`, потім `ONLY=models node apps/workspace/e2e/screens.mjs` (NODE_PATH з playwright). Скріншоти лягають у `artifacts/workspace` (у мене — `artifacts/workspace-models`).
- У браузері: шестерня → «Модель агента» → вибрати Flash-Lite. В «Агенті» тапнути чип моделі → «Gemini Flash» лише для розмови. Надіслати «перевір ліміт» → натиснути «Перемкнути на Gemini Flash-Lite».
- Перевірки на справжніх ключах і пристроях описані в `БОРГИ.md` §3 і `tasks/workspace-model-select/notes.md` («Перевірити власнику»).

## Питання до оркестратора

- Виправити в PROACTIVE.md (рішення 26 і таблиця команд) `agent.thread.setModel` на `agent.thread.set-model`, а `settings.set` на `agent.settings.set`.
- Додати в AGENTS.md («Команди») рядок про `ONLY=…` для `apps/workspace/e2e/screens.mjs`: AGENTS.md поза моїм scope.
- `ws_setting` тепер є в схемі. W8c / W8f можуть писати туди `ws.mirror.enabled` і `ws.notifier` через `wsSettingId` з `@study/agent-module`. Можливо, цей хелпер варто перенести в `modules/workspace`.
