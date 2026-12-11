# Карта перенесення Share-Archive → монорепозиторій

Джерело: `legacy/share-archive/` — клон `Arburano/share-archive` (`git clone https://github.com/Arburano/share-archive legacy/share-archive`, у `.gitignore`, лише для читання).
Ціль: `packages/vault`, `packages/providers`, `modules/inbox`, `plugins/*`, окремий додаток `apps/archive` (акцент `blue`).

Статуси: `todo` · `spec` · `impl` · `review` · `done`. Тип: `logic` (implementer), `native` (port-native), `ui` (implementer).

## F0 — фундамент (без нього нічого не стартує)

| ID | Що | Вихідні файли | Ціль | Тип | Залежить | Статус |
|---|---|---|---|---|---|---|
| core | rate limiter, UUIDv7 (дати — разом з UI) | `lib/core/dates.dart`, `lib/core/rate_limiter.dart` | `packages/core` | logic | — | done |
| vault | читання/запис item/project/source/board, атомарний запис, злиття конфліктів Syncthing, VTT | `lib/vault/*.dart`, `schemas/*.json` | `packages/vault` | logic | core | done |
| secrets | ключі API | `lib/providers/secrets.dart` | `apps/app/src/platform/secrets` | logic | — | todo |
| commands | реєстр `defineCommand` + CLI `life` | — (нове) | `packages/commands`, `apps/cli` | logic | — | done |
| queue | формат і API черги `Inbox/queue/` (нові типи `download`, `transcribe_upload`, `notify`), claim/done/failed, retry | `schemas/queue-task.schema.json`, `docs/sync.md` | `packages/vault/queue` | logic | vault | todo |
| messages | повідомлення агента: команда `notify.send` → файл `type: notify` у черзі; CLI `life notify send`; історія в додатку | — (нове) | `modules/messages` | logic | queue, commands | todo |

## F1 — нативні плагіни

| ID | Що | Вихідні файли | Ціль | Тип | Залежить | Статус |
|---|---|---|---|---|---|---|
| share-target | Share з інших додатків | `ShareIntents.kt`, `MainActivity.kt`, `lib/platform/share_bridge.dart` | `plugins/share-target` | native | — | todo |
| ytdlp | yt-dlp + ffmpeg як бібліотека для `bg-service` (Android), sidecar на десктопі | `Downloader.kt`, `lib/platform/downloader_api.g.dart` | `plugins/background/android/ytdlp`, `apps/app/src-tauri/binaries` | native | — | todo |
| storage | доступ до всіх файлів | `lib/platform/storage_access.dart` | `plugins/storage` | native | — | todo |
| ig-session | вхід в Instagram, cookies | `lib/features/settings/instagram_login_screen.dart` | `plugins/ig-session` | native | — | todo (не чіпати без запиту) |
| bg-service | foreground service + черга `Inbox/queue/`: фонове завантаження медіа (yt-dlp), відправка аудіо на транскрипцію, прогрес у сповіщенні; десктоп — потік Rust + трей | `Downloader.kt`, `docs/sync.md` (розділ про чергу) | `plugins/background` | native | ytdlp, storage | todo |
| bg-worker | періодичний WorkManager (15 хв) без WebView: нові задачі з черги й повідомлення → сповіщення | — (нове) | `plugins/background` | native | bg-service, notify | todo |
| notify | локальні сповіщення (`tauri-plugin-notification`), дозвіл POST_NOTIFICATIONS, канали Android | — (нове) | `plugins/background`, `apps/app/src/platform/notify` | native | — | todo |

## F2 — логіка

| ID | Що | Вихідні файли | Ціль | Тип | Залежить | Статус |
|---|---|---|---|---|---|---|
| detect | тип джерела за URL | `lib/downloaders/detect.dart` | `packages/vault/src/detect.ts` (потрібен vault для дублів) | logic | core | done |
| page-fetch | сторінки → текст | `lib/downloaders/page_fetcher.dart` | там само | logic | detect | todo |
| video-dl | аргументи yt-dlp, медіа; ставить задачу `download` у чергу замість прямого запуску | `lib/downloaders/video_downloader.dart` | там само | logic | detect, queue | todo |
| instagram | пости через сесію | `lib/downloaders/instagram.dart` | там само | logic | ig-session | todo |
| llm | Gemini | `lib/providers/llm.dart`, `lib/providers/gemini/*` | `packages/providers/llm` | logic | secrets | todo |
| transcriber | Groq Whisper | `lib/providers/transcriber.dart`, `lib/providers/groq/*` | `packages/providers/transcribe` | logic | secrets | todo |
| feeds | RSS/новини | `lib/providers/feeds/feed_reader.dart` | `packages/providers/feeds` | logic | core | todo |
| web-search | веб-пошук | `lib/providers/web/web_search.dart` | `packages/providers/web` | logic | core | todo |
| pipeline | черга кроків fetch → transcribe → enrich, повтори; довгі кроки — через `queue`, решта доробляється при відкритті | `lib/pipeline/step_queue.dart`, `fetch.dart`, `transcribe.dart`, `enrich*.dart` | `modules/inbox/pipeline` | logic | vault, queue, page-fetch, video-dl, llm, transcriber | todo |
| research | research, fact-check, digest, evidence | `lib/pipeline/research.dart`, `fact_check.dart`, `digest.dart`, `evidence.dart` | `modules/inbox/research` | logic | llm, web-search | todo |
| search | локальний пошук | `lib/features/search/local_search.dart` | `modules/inbox/search` | logic | vault | todo |

## F3 — UI у `apps/archive` (після цього Flutter-версію можна заморозити)

| ID | Екрани | Вихідні файли | Залежить | Статус |
|---|---|---|---|---|
| ui-shell | оболонка, вкладка Inbox, налаштування, кошик, дозволи (сповіщення, фон, батарея) | `features/shell`, `features/settings` | vault, notify | todo |
| ui-messages | стрічка повідомлень агента, відкриття з натискання на сповіщення | — (нове) | messages | todo |
| ui-capture | шторка збереження | `features/capture` | share-target, pipeline | todo |
| ui-inbox | стрічка, календар, елемент, медіа, плеєр | `features/inbox`, `features/item`, `features/common` | pipeline | todo |
| ui-topics | теми, мудборд, графік активності | `features/topics` | vault | todo |
| ui-news | новини, джерела, рідер | `features/news` | feeds | todo |
| ui-search | пошук, research, fact-check | `features/search`, `features/research` | search, research | todo |

## Прогрес

- `core`: `RateLimiter` у `packages/core/src/limits` (тести з Dart перенесено). UUIDv7 уже був. Форматування дат (`dayLabel`, `formatBytes`) переїде з `ui-inbox` через `Intl`.
- `vault`: `packages/vault` — `Vault` (записи, кошик, теми, джерела, мудборд, AI-шари), `detect`, `vtt`, `board`; `VaultFs` + `nodeFs`. Формат файлів той самий, що у Flutter (тести з `vault_test.dart` + нові на `saveFetched`, транскрипти, кошик). Не перенесено: злиття конфліктів Syncthing і `archive_tools` (бекап zip, `.stignore`) — окремими задачами.
- `commands`: `packages/commands` (`defineCommand`, `Registry`, пропозиції, `toolDefinitions` для function calling, CLI-генератор) + `apps/cli` (бінарник `life`, пропозиції у `Inbox/proposals/`). Команди архіву — `modules/inbox/src/commands.ts`.
- `apps/archive`: заготовка Tauri-додатка з акцентом `blue` і стрічкою записів на mock-vault.
