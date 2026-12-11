# Рішення перенесення

- Ціль: TS + Tauri v2 у монорепозиторії Study-app; без хаба.
- Archive — **окремий Tauri-додаток** `apps/archive` (свій ярлик, вікно, identifier, акцент `blue`), а не вкладка Study. Спільне — через `packages/*`. Причина: кожен додаток екосистеми має відкриватися за 1 с одразу на свій екран і мати свій Share-перехоплювач (docs/ECOSYSTEM.md).
- Назви пакетів лишаються в scope `@study/*`, щоб не ламати імпорти Study; перейменування на `@life/*` — окремим комітом, коли з'явиться третій додаток.
- Файлова система vault — через інтерфейс `VaultFs`: `nodeFs` для CLI і тестів (`@study/vault/node`), адаптер `tauri-plugin-fs` у `apps/archive/src/platform`.
- Джерело для перенесення — репозиторій `Arburano/share-archive` (гілка з робочим Flutter-кодом), склонований у `legacy/share-archive/` (у `.gitignore`, лише для читання).
- Агент керує через CLI `life` (не MCP).
- Sky не використовуємо: Claude Code subagents дають ізольований контекст і вибір моделі в хмарі.
- Робота з картками задач — набір `scoped-agents-kit` (скіл `delegate`, `scripts/task.mjs`, хук scope-guard); скіл `port` — надбудова над ним.
- Фонова робота: Kotlin foreground service + WorkManager у `plugins/background`; TS лише ставить задачі в `Inbox/queue/`.
- Повідомлення агента з ПК — файли `type: notify` у `Inbox/queue/` через Syncthing, без хаба й push-сервісу.
- `queue-task.schema.json` розширюється новими типами (`download`, `transcribe_upload`, `notify`) і полями (`title`, `body`, `link`, `progress`). Flutter-версія ігнорує невідомі типи; перевірити це перед злиттям `queue`.
- Instagram (`ig-session`) не змінюється без прямого запиту власника.
- Пропозиції агента (`mutates: true` без `--yes`) — файли `Inbox/proposals/<uuidv7>.json`. Тека синхронізується Syncthing, тож пропозицію з ПК можна підтвердити на телефоні. Flutter-версія читає лише `items/`, `projects/`, `sources/`, `boards/`, `trash/` і цю теку ігнорує.
- CLI `life` знаходить `Inbox/` так: `LIFE_INBOX` → `~/.config/lifeos/config.json` (`%APPDATA%\lifeos\config.json` на Windows) → `~/Documents/ShareArchive/Inbox`.
- `detect` живе в `packages/vault` (а не в `packages/providers`), бо vault шукає дублі за канонічним URL.
- Archive у TS-версії має **дизайн Flutter-версії** (монохром, Onest, Phosphor) — запит власника 2026-12-11. Тема — `[data-app="archive"]` у `tokens.css`; синій акцент у ньому поки не використовується.
- Веб-пошук для research і fact-check — **Keenable** (безкоштовний ключ, 100 000 запитів/міс, без картки; без ключа — публічний ендпоінт з лімітом на IP), далі Wikipedia, Hacker News, Reddit. Brave Search відкинуто: безкоштовного тарифу немає, потрібна картка. Відповідь 402 (вичерпано місяць) = чекати наступного місяця, не платити.
- **Telegram-бот — на Google Apps Script** (`services/tg-inbox`), а не на пристрої: тригер раз на 10 хв (`getUpdates`), пост і файли → тека на Google Drive власника, потім повідомлення видаляється з чату. Пристрій забирає записи POST-запитом з `API_KEY` і підтверджує. Сервера немає (як і GAS-конектор синхронізації); токен бота — лише у Script properties.
