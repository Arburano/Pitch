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
