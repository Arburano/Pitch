# Архітектура Study App

Персональний «навчальний комбайн» для **ПК (Windows/Linux) і Android 13** з однієї кодової бази, з офлайн-роботою і синхронізацією між пристроями (не realtime: раз на годину + вручну + при відкритті/закритті).

Модулі:

1. **Мови та медіа:** власний плеєр (фільми / серіали / аніме / YouTube / локальні файли), автопошук субтитрів, клікабельні слова, словник, Sentence Mining, FSRS, аналіз складності серії, офлайн-завантаження відео разом із субтитрами.
2. **Курси (будь-який предмет):** урок як блоки тексту/веб-сторінки/відео, виділення з нотатками/питаннями/ШІ, конспект, прогресивна майндмапа, ШІ-наставник (діагностика → план → уроки → слабкі місця → контроль) — функціонал LearnHarness.
3. **Лабораторія електроніки:** симулятори схем (CircuitJS1), Arduino (avr8js + Wokwi elements), PCB (Gerber), автоперевірка практичних завдань.
4. **Здоров'я / 3D-тіло:** модель тіла по системах, зафарбовування вивченого.

Вихідне обговорення (PDF) зводиться до рішення, описаного нижче. Розбір макетів — [`SCREENS.md`](SCREENS.md), дизайн-система — [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md), етапи — [`ROADMAP.md`](ROADMAP.md).

---

## 1. Ключові рішення

| #   | Рішення                                                                                                                                                      | Чому                                                                                                                                                               | Відкинуті альтернативи                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Tauri v2** (Rust-ядро + системний WebView) для Windows, Linux і Android з одного коду                                                                      | 3D, симулятори, майндмапа, виділення тексту — все веб-технології; вони живуть прямо в UI без «мостів». Малий розмір (~15–25 МБ), мало RAM                          | Flutter (довелося б тягнути WebView-острови для всіх веб-модулів і JS-міст), Electron + Capacitor (два рантайми, важкий ПК-білд) |
| 2   | **React 19 + TypeScript (strict) + Vite**                                                                                                                    | Найбільша екосистема для потрібних бібліотек (Cytoscape, three/R3F, CodeMirror)                                                                                    | —                                                                                                                                |
| 3   | **Local-first:** SQLite на кожному пристрої — джерело правди                                                                                                 | Повна офлайн-робота, миттєвий FTS5-пошук                                                                                                                           | Google Sheets як основна БД (повільно, ліміти, не працює офлайн)                                                                 |
| 4   | **Синхронізація через Google Apps Script Web App** ↔ Google Sheets (рядки) + Google Drive (файли нотаток)                                                    | Безкоштовно, без власного сервера, без OAuth-токенів, що протухають кожні 7 днів у тестовому режимі; таблиці зручно переглядати/правити з ПК                       | Синхронізація одного `.sqlite` файлу через Drive (конфлікти й втрата даних), власний VPS                                         |
| 5   | **Важкі файли (відео, субтитри, Gerber) — Syncthing** між ПК і телефоном (зовнішня утиліта)                                                                  | P2P по Wi-Fi, без ліміту розміру, не займає Google Drive                                                                                                           | Drive (ліміти GAS ~50 МБ на запит)                                                                                               |
| 6   | **Платформозалежне — тонкі адаптери:** ПК → sidecar-и `yt-dlp` + `ffmpeg`; Android → власний Kotlin Tauri-плагін (NewPipeExtractor, ремукс HLS, WorkManager) | Решта коду однакова                                                                                                                                                | —                                                                                                                                |
| 7   | **ШІ через абстракцію `AiProvider`**, за замовчуванням Gemini API (модель налаштовується)                                                                    | Контекстний переклад, відповіді на виділене, тести, плани, демо. Можна підмінити провайдера                                                                        | —                                                                                                                                |
| 8   | **Джерела медіа — плагінна система провайдерів.** Вбудовані тільки легальні: локальні файли, прямі URL, YouTube, власні медіасервери (Jellyfin/Plex-подібні) | Застосунок тільки для себе (APK без сторів), але репозиторій не містить скрейперів піратських сайтів. Сторонні провайдери користувач підключає сам як аддон за URL | —                                                                                                                                |
| 9   | Ідентифікатори **UUIDv7**, версія запису — **HLC** (hybrid logical clock), м'яке видалення                                                                   | Немає колізій офлайн-записів, LWW стійкий до розсинхрону годинників                                                                                                | автоінкремент, `updated_at` з годинника пристрою                                                                                 |

---

## 2. Технологічний стек

### Клієнт (спільний для всіх платформ)

| Шар                        | Технологія                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Оболонка                   | Tauri v2 (`tauri`, `tauri-build`), capabilities за принципом мінімальних прав                                                                                                                                                                          |
| UI                         | React 19, TypeScript strict, Vite                                                                                                                                                                                                                      |
| Маршрутизація              | TanStack Router (типізовані маршрути, code-splitting за модулями)                                                                                                                                                                                      |
| Серверний/асинхронний стан | TanStack Query (запити до БД і нативних команд як «сервера»)                                                                                                                                                                                           |
| UI-стан                    | Zustand (плеєр, layout, сесія повторення)                                                                                                                                                                                                              |
| Стилі                      | Tailwind CSS v4 + CSS-змінні з `packages/ui/src/styles/tokens.css`; кастомні варіанти `compact / landscape / medium / expanded / touch`                                                                                                                |
| Доступні примітиви         | Radix UI (Dialog, Popover, Tabs, Slider…), `vaul` для bottom sheet                                                                                                                                                                                     |
| Локалізація                | власний типізований i18n: словники `uk.ts`/`en.ts` з одним типом `Messages`, хук `useT()`, множина через `Intl.PluralRules`, дати/числа через `Intl` з локаллю інтерфейсу; мова зберігається в налаштуваннях                                           |
| Шрифти/іконки              | `@fontsource/cormorant-garamond`, `@fontsource/pt-sans`, `@fontsource/pt-mono`, Material Symbols локально                                                                                                                                              |
| БД                         | SQLite через власні Rust-команди на `rusqlite` (`db_execute` / `db_batch`, [ADR 0001](adr/0001-sqlite-rusqlite.md)) + **Drizzle ORM** (`sqlite-proxy`) для схем, міграцій і типізованих запитів; FTS5 для пошуку; у браузері — sql.js                  |
| Відео                      | Власний плеєр на `HTMLVideoElement` + `hls.js`; локальні файли через asset-протокол Tauri (`convertFileSrc`); YouTube — IFrame Player API для онлайн або витягнутий потік                                                                              |
| Субтитри                   | власний парсер SRT/VTT/ASS → JSON cues `{start,end,text}`; токенізатор + фразові дієслова                                                                                                                                                              |
| NLP                        | лематизація: форми з Wiktionary + правила `lemmaCandidates` у `packages/core` (замість `wink-lemmatizer`), список фразових дієслів, частотні/CEFR-списки (NGSL/NAWL, CEFR-J — **перевірити ліцензії**, Oxford 3000/5000 — лише якщо ліцензія дозволяє) |
| Офлайн-словник             | Kaikki.org (витяг Wiktionary) + частоти wordfreq → пакет JSONL.gz (~11 МБ, реліз `dict-en`), завантажується на вимогу й імпортується в локальну SQLite (див. §6 «Словник»)                                                                             |
| Інтервальне повторення     | `ts-fsrs`                                                                                                                                                                                                                                              |
| Майндмапа                  | Cytoscape.js + `cytoscape-elk` (ієрархічний layout)                                                                                                                                                                                                    |
| 3D                         | three.js без R3F, `packages/body3d`: GLB із BodyParts3D (CC BY 4.0, атрибуція в «Про програму») — ADR 0005                                                                                                                                             |
| Електроніка                | CircuitJS1 (GPL-2.0, в iframe), `avr8js` + `@wokwi/elements` (MIT), `pcb-stackup`/Tracespace (Gerber), KiCanvas (KiCad)                                                                                                                                |
| Редактор коду              | CodeMirror 6                                                                                                                                                                                                                                           |
| Markdown                   | `unified`/`remark` (конспекти `.md` з YAML front matter)                                                                                                                                                                                               |
| Тести                      | Vitest (+ Testing Library), Playwright (e2e на Vite-сервері з мок-адаптером Tauri), `cargo test`                                                                                                                                                       |
| Лінт/формат                | Biome; `tsc --noEmit`; `cargo clippy`, `cargo fmt`                                                                                                                                                                                                     |
| Пакети                     | pnpm workspaces (+ Turborepo, коли пакетів стане багато)                                                                                                                                                                                               |

### Нативні частини

| Платформа | Що                                                         | Як                                                                                                                                                                              |
| --------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ПК        | Завантаження YouTube/HLS, ремукс у `.mp4`, витяг субтитрів | `yt-dlp`, `ffmpeg` — завантажуються за потреби в `app_data_dir/tools` з перевіркою SHA-256 і запускаються з Rust (ADR 0004; зараз — субтитри YouTube, `src-tauri/src/ytdlp.rs`) |
| ПК        | Компіляція Arduino-скетчів офлайн                          | опційний sidecar `arduino-cli` → `.hex` для avr8js                                                                                                                              |
| ПК        | Таймер синхронізації                                       | Rust-задача (tokio interval) поки додаток відкритий + при старті/закритті                                                                                                       |
| Android   | YouTube (пошук, потоки, доріжки субтитрів)                 | Kotlin-плагін `tauri-plugin-media` з **NewPipeExtractor**                                                                                                                       |
| Android   | Фонове завантаження + ремукс HLS → `.mp4`                  | WorkManager + ремукс (FFmpegKit офіційно знятий з підтримки у 2025 → брати підтримуваний форк або Media3 Transformer; **перевірити на старті етапу**)                           |
| Android   | Синхронізація раз на годину у фоні                         | Етап 1: при старті/resume/pause + щогодини поки відкрито. Пізніше: WorkManager (`NetworkType.CONNECTED`) у Kotlin, який читає ту саму SQLite                                    |
| Android   | Компіляція Arduino                                         | онлайн-компілятор (Wokwi Hexi API) або `arduino-cli` на ПК у домашній мережі; офлайн — бібліотека передкомпільованих `.hex` уроків                                              |
| Обидві    | Секрети (ключ GAS, ключ Gemini)                            | команди `secret_get` / `secret_set`: поки файл `secrets.json` (0600) у каталозі даних; далі — `keyring` (ПК) / Android Keystore ([ADR 0002](adr/0002-secrets-storage.md))       |

### Хмара (без власного сервера)

| Компонент              | Технологія                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Конектор синхронізації | Google Apps Script Web App (`services/gas-connector`, TypeScript + `clasp`)                                    |
| Структуровані дані     | Google Sheets (по аркушу на таблицю)                                                                           |
| Файли                  | Google Drive: `/StudyApp/Notes/*.md`, `/StudyApp/Mindmaps/*.json`, `/StudyApp/Circuits/`, `/StudyApp/Backups/` |
| Метадані медіа         | TMDB API (фільми/серіали), AniList GraphQL (аніме)                                                             |
| Субтитри               | каскад: Wyzie Subs (реалізовано) → SubDL → OpenSubtitles REST (ключі — в налаштуваннях)                        |
| ШІ                     | Gemini API (через `AiProvider`)                                                                                |

---

## 3. Структура репозиторію

```
Study-app/
├── AGENTS.md                    # правила для агентів (читати першим)
├── CLAUDE.md                    # → вказує на AGENTS.md
├── docs/                        # архітектура, дизайн-система, екрани, роадмап, ADR
│   └── adr/                     # рішення: 0001-tauri.md, 0002-sync-gas.md …
├── design/
│   └── reference/               # макети Stitch (HTML) + скріншоти + оригінальна дизайн-система
├── apps/
│   ├── dock/                    # AI Dock (ПК і Android): пошук за змістом і чистка файлів (ADR 0009)
│   └── app/                     # Study — застосунок Tauri (Windows, Linux, Android); решта додатків — AGENTS.md
│       ├── src/                 # фронтенд (React)
│       │   ├── app/             # bootstrap, роутер, провайдери, AppShell
│       │   ├── routes/          # файлові маршрути TanStack Router (тонкі: склеюють фічі)
│       │   ├── features/        # вертикальні модулі (див. нижче)
│       │   ├── platform/        # адаптери до Tauri: db, fs, media, sync, secrets (+ mock для тестів/браузера)
│       │   └── shared/          # хуки, утиліти, i18n (uk.ts — еталон, en.ts)
│       └── src-tauri/
│           ├── src/             # Rust: команди, sync-таймер, sidecar-оркестрація, HLC
│           ├── migrations/      # SQL-міграції (генеруються з Drizzle)
│           ├── capabilities/    # дозволи Tauri
│           └── gen/android/     # згенерований Android-проєкт
├── packages/
│   ├── ui/                      # дизайн-система: src/styles/tokens.css (джерело правди), theme.css, примітиви, shell-и, layout-класи, Sheet
│   ├── core/                    # чиста доменна логіка (без React/Tauri): субтитри, токенізація,
│   │                            #   лематизація, CEFR-аналіз, FSRS-обгортка, W3C-якорі виділень,
│   │                            #   розблокування майндмапи, HLC
│   ├── db/                      # Drizzle-схема, міграції, репозиторії, FTS
│   ├── sync/                    # протокол синхронізації (типи + zod), клієнт outbox/pull, LWW
│   ├── ai/                      # AiProvider, промпти, черга офлайн-запитів, zod-схеми відповідей
│   ├── search/                  # пошук за змістом: вектори, дублікати, черга індексації (без React/Tauri)
│   └── media-sources/           # інтерфейс SourceProvider + вбудовані: local, url, youtube, jellyfin; субтитри-провайдери; TMDB/AniList
├── sandboxes/                   # ізольовані веб-бандли, що вантажаться в iframe
│   ├── circuitjs/               # CircuitJS1 + міст postMessage
│   ├── avr/                     # avr8js + @wokwi/elements + міст
│   ├── gerber/                  # pcb-stackup
│   └── ai-demo/                 # рантайм для ШІ-згенерованих HTML/JS-демо
├── plugins/
│   └── tauri-plugin-media/      # Kotlin (Android) + Rust: NewPipeExtractor, завантаження, ремукс, WorkManager
├── services/
│   └── gas-connector/           # Google Apps Script: doPost, upsert/pull, Drive-файли, onEdit-тригер
└── scripts/                     # завантаження sidecar-ів, збірка словника Kaikki, генерація GLB
```

### Модулі фронтенду (`apps/app/src/features/`)

Навігація — [ADR 0006](adr/0006-navigation-worlds.md) і [ADR 0007](adr/0007-study-courses.md): Сьогодні · Книги · Курси · Мови · Мозок, окремо Прогрес. Спільне для кількох фіч — у `src/shared/` (`media` — історія переглядів і джерело плеєра, `stats` — хвилини й серія, `ui` — `HeroScreen`, великі кнопки).

| Фіча        | Відповідає за                                                                                             | Екрани                   |
| ----------- | --------------------------------------------------------------------------------------------------------- | ------------------------ |
| `home`      | «Сьогодні»: що продовжити, хвилини до цілі, входи в розділи                                               | `/`                      |
| `languages` | вхід у «Мови»: недивлене відео, відкрити інше                                                             | `/languages`             |
| `player`    | плеєр, субтитри, жести/хоткеї, автопауза, картка слова (логіка субтитрів — `packages/core/src/subtitles`) | `/languages/watch`       |
| `courses`   | каталог, план, урок з інтерактивами, питання, картки (вміст і формули — `packages/courses`)               | `/courses`, `/courses/…` |
| `brain`     | вправи на увагу, пам'ять, логіку, швидкість; рекорди по рівнях (логіка — `packages/core/src/training`)    | `/brain`, `/brain/:id`   |
| `progress`  | хвилини по днях, серія, результати вправ                                                                  | `/progress`              |
| `sync`      | статус, журнал, «Синхронізувати зараз», конфлікти                                                         | індикатор + налаштування |
| `settings`  | налаштування, ключі, джерела/аддони                                                                       | `/settings`              |

Правило залежностей: `routes → features → (packages/ui, packages/core, packages/db, packages/sync, packages/ai, packages/media-sources) → platform`. Фічі **не імпортують одна одну напряму** — спільне виноситься в `packages/*` або спілкується через події/маршрути. `packages/core` не залежить ні від чого платформного.

---

## 4. Модель даних (SQLite)

Кожна **синхронізована** таблиця має службові колонки:

| Колонка      | Тип     | Призначення                                              |
| ------------ | ------- | -------------------------------------------------------- |
| `id`         | TEXT    | UUIDv7                                                   |
| `created_at` | INTEGER | мс UTC                                                   |
| `updated_at` | INTEGER | мс UTC (для людей і сортування)                          |
| `rev`        | TEXT    | HLC `"<ms>-<counter>-<deviceId>"` — порівнюється для LWW |
| `device_id`  | TEXT    | хто останній змінив (`pc-win`, `android-13`…)            |
| `is_deleted` | INTEGER | м'яке видалення (tombstone)                              |

Репозиторій (`createRepository` у `packages/db`) при кожному записі ставить новий `rev`, `updated_at`, `device_id` і **в тій самій транзакції** кладе рядок у `sync_outbox` та зберігає стан годинника HLC (`local_meta.hlc_last`). Реєстр синхронізованих таблиць і режим злиття (`lww` / `append`) — `SYNCED_TABLES` у `packages/db/src/tables.ts`.

Реалізовано на етапі 0: `media`, `media_episode`, `media_progress`, `vocab_word`, `vocab_context`, `srs_card`, `srs_review_log`, `activity_log`, `training_attempt` + локальні `sync_outbox`, `local_meta`. Решта таблиць нижче з'являється міграціями на своїх етапах.

### Таблиці (основні)

**Медіа і мови**

- `media` — `kind` (movie / series / anime / youtube / local / url), `tmdb_id`, `anilist_id`, `youtube_id`, `title`, `poster_url`, `year`, `source_ref` (URL для `url`, `ім'я|розмір` файлу для `local` — щоб упізнати те саме джерело знову; міграція 0002).
- `media_episode` — `media_id`, `season`, `number`, `title`, `duration_ms`.
- `media_progress` — `episode_id`, `position_ms`, `finished`, `last_watched_at`. Плеєр пише позицію раз на 10 с, на паузі й при виході; продовжує на 3 с раніше; «переглянуто» — ≥ 95% (для відео від 10 хв — ще й останні 30 с), правила в `packages/core/src/media/progress.ts`. Час перегляду — `activity_log` з `kind = watch`.
- `subtitle_track` — `episode_id`, `lang`, `source` (wyzie/subdl/opensubtitles/embedded/whisper/manual), `offset_ms`, `file_ref` (відносний шлях до `.json` cues).
- `episode_analysis` — `episode_id`, `known_pct`, `cefr_range`, `top_new_words` (JSON) — кеш, можна перерахувати.
- `vocab_word` — `lemma`, `lang`, `pos`, `ipa`, `meaning` (значення, вибране людиною), `freq_rank`, `status` (unknown / learning / known / ignored), `is_phrase`. Одне слово = один рядок на лему й мову.
- `vocab_context` — `word_id`, `surface` (як було в тексті: `caught`), `sentence`, `translation`, `source_kind` (video / song / book), `source_id`, `source_title`, `start_ms`, `end_ms`, `frame_ref` (ключ кадру в IndexedDB цього пристрою; на іншому картка без кадру), `audio_ref`.
- `srs_card` — `kind` (word / mark / text), `word_id` (id слова, цитати чи джерела), `front`/`back` для цитат і висловів, поля FSRS-6 (`due`, `stability`, `difficulty`, `scheduled_days`, `learning_steps`, `reps`, `lapses`, `state`, `last_review`). Планування — `packages/core/src/srs` (ts-fsrs, MIT): 15 нових на день, черга одна на всі види карток.
- `srs_review_log` — **append-only**: `card_id`, `rating`, `reviewed_at`, знімок полів FSRS (`from` — стан до відповіді).
- `song` — **лише на пристрої**: назва, виконавець, рядки з часом (JSON), звідки текст, розбір. Тексти пісень захищені авторським правом, тому не синхронізуються.

**Книги, читання, перевірка здібностей** (міграція 0014)

- `book` — назва, автор, формат, `file_hash`, мова, слова, місце читання, `ai_allowed` (чи можна надсилати уривки в Gemini). Синхронізується.
- `book_mark` — виділення й нотатки: розділ, блок і зсув початку й кінця, `quote`, `kind` (thought / fact / term / question / note), `note`. Синхронізується.
- `book_section` — **лише на пристрої**: текст розділу блоками (JSON). Файл книги не синхронізується: на іншому пристрої його треба відкрити ще раз, і за `file_hash` підтягнуться місце й нотатки.
- `reading_attempt`, `benchmark_result` — **append-only**: спроби скорочитання і результати перевірки здібностей.
  Швидкий тест пише в `benchmark_result` з `test` = `quick-attention` / `quick-memory` / `quick-logic` / `quick-speed`.
- `lesson_attempt` — **append-only** (міграція 0015): `course`, `lesson`, `correct`, `total`, `at`. Самі уроки — у `packages/courses`, не в базі.
- `ai_cache` — **лише на пристрої**: відповіді Gemini за хешем запиту, щоб не питати двічі.

**Курси та уроки за матеріалами власника** (задум, не зроблено; готові курси — `lesson_attempt` вище)

- `course` — `title`, `subject`, `kind` (generic / health / electronics / language-grammar), `plan_json` (роудмап від ШІ).
- `lesson` — `course_id`, `number`, `title`, `source_url`, `content_ref` (`.md`/HTML у файлах), `block_count`.
- `lesson_progress` — `lesson_id`, `read_cursor`, `max_read_block`, `status` (locked / available / reading / mastered), `pre_score`, `mastery_score`.
- `highlight` — W3C Web Annotation: `lesson_id`, `lesson_number`, `source`, `block_id`, `exact`, `prefix`, `suffix`, `start`, `end`.
- `annotation_item` — `highlight_id`, `kind` (note / question / ai_answer), `body`.
- `mindmap_node` — `course_id`, `lesson_id`, `parent_id`, `label`, `kind` (system / lesson / concept / note), `unlock_at_block`, `unlocked_at`, `highlight_id?`.
- `mindmap_edge` — `source_id`, `target_id`, `kind`.
- `knowledge_gap` — `course_id`, `lesson_id`, `topic`, `evidence`, `resolved_at`.
- `assessment_attempt` — **append-only**: `course_id`, `lesson_id?`, `kind` (pre / mastery), `score`, `answers_json`.

**Тіло та лабораторія**

- `body_progress` — `structure_id` (стабільний ID мешу: `endo_thyroid`, `cardio_heart`…), `system_id`, `percent`, `mastery_passed`.
- `circuit` — `title`, `engine` (circuitjs / avr / gerber), `data_ref`, `sketch`, `task_json`.
- `lab_attempt` — **append-only**: `circuit_id`, `passed`, `measurements_json`.

**Активність**

- `study_session` — `planned_at`, `track`, `title`, `duration_min`, `status` (scheduled / due / completed).
- `activity_log` — **append-only**: `kind`, `minutes`, `ref_id` (для барчарту, стріку, ціли дня).
- `training_attempt` — **append-only**: `exercise` (schulte / differences / corsi / lastn / series / matrix / sprint; старі рядки `nback` не читаються — там був інший бал), `score` (одиниця — у каталозі вправ: секунди / обсяг / правильні / відсотки), `level` (стартовий рівень спроби: N для N-back, початкова довжина для Корсі, 1–3 для решти; з нього `nextLevel` рахує старт наступної), `mistakes`, `duration_ms`, `at`.

**Finance** (міграція 0004, спільна схема: ці таблиці є і в базі Study — рішення 7 у `docs/finance/PLAN.md`; усі `lww`; суми — цілі `*_minor`, дати `YYYY-MM-DD`)

- `fin_account` — `name`, `kind` (card / cash / deposit / broker / crypto / other), `currency`, `opening_balance_minor`, `institution?`, `icon`, `sort`, `archived`, `rate_bp?`, `matures_on?`.
- `fin_category` — `name`, `kind` (expense / income), `parent_id?`, `icon`, `color_slot` (1–8 → `--c-cat-N`), `sort`, `archived`.
- `fin_tx` — `kind` (expense / income / transfer), `amount_minor`, `currency`, `account_id`, `category_id?`, `to_account_id?`, `to_amount_minor?`, `base_amount_minor` і `fx_rate?` (знімок курсу на момент операції), `title`, `note?`, `counterparty?`, `tag?`, `subscription_id?`, `occurred_at` (мс UTC), `local_date`; індекси за `local_date`, `account_id`, `category_id`.
- `fin_subscription` — `title`, `amount_minor`, `currency`, `account_id`, `category_id?`, `period` (week / month / quarter / year), `every`, `next_charge_on`, `remind_days_before`, `active`, `note?`.
- `fin_budget` — `month` (`YYYY-MM`), `category_id?` (null — весь місяць), `limit_minor`. Унікальність (місяць, категорія) — на читанні за найновішим `rev`.
- `fin_holding` — `account_id`, `symbol`, `asset` (stock / etf / fund / crypto / bond), `quantity` (десятковий рядок), `cost_minor?` (собівартість усієї позиції у `currency`), `currency` (валюта ціни/собівартості). Ринкова вартість не зберігається — рахується з `fin_market_cache` (F8, `docs/finance/PLAN.md` рішення 19).
- `fin_setting` — `key`, `value` (JSON). Унікальність `key` — на читанні за найновішим `rev`.
- `ws_project` (Workspace) — `name`, `goal?`, `status` (active / paused / done), `sort_key`, `notes_folder?` (шлях у vault), `icon?`, `due_date?` (`YYYY-MM-DD`).
- `ws_task` — `project_id?` (null — «Вхідні»), `parent_id?`, `title`, `note_md?`, `status` (todo / doing / done / cancelled), `priority` (1–4, типово 4), `due_at?` (UTC ISO), `due_local_date?` (`YYYY-MM-DD`), `due_local_time?` (`HH:MM`; null — на весь день), `time_zone?` (IANA), `reminders_json` (масив хвилин до терміну), `repeat_rule?` (підмножина RRULE), `checklist_json` (`{id,text,done}[]`), `links_json` (`{kind: note|archive|finance, ref, title}[]`), `sort_key`, `completed_at?` (мс UTC), `source` (user / agent / quick); індекси за `project_id`, `due_local_date`, `status`. Міграція 0010 (W8d): `estimate_min?` (5…600 хв; null — планувальник бере 30), `plan_date?` (`YYYY-MM-DD` — «зробити цього дня», план, а не термін), `plan_time?` (`HH:MM`, лише разом із `plan_date`). Наступний екземпляр повтору бере `estimate_min`, але не `plan_*`.
- `ws_day_template` (міграція 0010, `lww`) — шаблон дня (docs/workspace/PROACTIVE.md, W8d): `name`, `weekdays_json` (`number[]`, 1 = пн … 7 = нд; день тижня — щонайбільше в одному шаблоні, `ws.day.template.set` кидає `template_overlap`), `wake_time`, `sleep_time` (`HH:MM`), `morning_offset_min` (ранковий план = підйом + зсув), `blocks_json` (`{id, kind: sleep|work|focus|gym|meal|commute|free|custom, start, end, label?, projectIds?, nudge?, days?}[]`; без перетинів у межах дня тижня, через північ — лише `sleep`; `days` — блок лише в ці дні шаблону, напр. спортзал пн/ср/пт), `quiet_json` (`{start, end}`), `nudge_json` (`{cooldownMin, maxPerDay|null, freeBlocks, workBlocks, checkIns}`), `sort_key`. Типові «Будні» / «Вихідні» створює `ws.day.setup` (і перший `ws.day.plan`) з id `uuidv5("ws:day-template:weekdays|weekend")`.
- `ws_day_plan` (міграція 0010, `lww`) — рядок на дату, id `uuidv5("ws:day:<date>")`: `local_date`, `template_id?`, `blocks_json?` (правки лише цього дня; null — блоки шаблону), `skip_json` (id задач, прибраних з дня), `items_json?` (кеш останнього `DayPlan`), `status` (draft / accepted), `accepted_at?` (UTC ISO), `summary?`, `summary_model?`; індекс за `local_date`. Воля користувача — у полях задач, `skip_json` і `blocks_json`; `items_json` відтворюється `planDay`.
- `ws_goal` (міграція 0016, `lww`) — цілі: `period` (year / quarter / week), `period_key` (`2026`, `2026-Q4`, `2026-W53` — ISO-тиждень), `title`, `done_at?`, `sort_key`.
- `agent_profile` (міграція 0017, `lww`) — команда агентів: `name`, `color` (blue / red / yellow / green / violet / pink / cyan / orange), `shape` (міграція 0018: star / circle / square / diamond / rectangle / triangle), `role`, `instructions` (soul.md агента); `agent_thread.agent_id?` — з ким розмова (null — головна Іскра). Команди `ws.agent.*` (`modules/workspace/src/team.ts`): агент їх лише пропонує. Делегування й конектори (не синхронізуються) — ADR 0008.
- `ws_setting` (міграція 0009, `lww`) — налаштування Workspace і агента, не секрети: `key`, `value_json`; id — UUIDv5 від `ws:set:<key>` (простір `WS_SETTING_NAMESPACE` у `modules/agent/src/models.ts`), унікальність `key` — на читанні за найновішим `rev`, як `fin_setting` / `sp_setting`. Ключі W8a: `agent.model`, `agent.backgroundModel` (`gemini:<id>` / `groq:<id>`), `agent.experimentalModels` (bool), `agent.modelsCache` (`{ fetchedAt, gemini: [{id,label,class}] | null, groq: [{id,label}] | null }`, кеш списку моделей з API на 7 днів). `ws.eveningTime` (`HH:MM`) — час вечірнього плану, спільний для пристроїв (`modules/workspace/src/settings.ts`, id у просторі `WORKSPACE_NAMESPACE`). Ключі API тут ніколи не лежать — лише системне сховище.
- `ws_time_entry` (міграція 0006, `lww`) — запис тайм-трекера: `task_id?`, `project_id?`, `kind` (pomodoro / stopwatch), `planned_minutes?` (лише pomodoro: 25 / 50 / довільне), `started_at` (UTC ISO), `ended_at?` (null — біжить або на паузі), `paused_ms` (сумарно призупинено, без поточної паузи), `paused_at?` (non-null, поки на паузі), `note?`, `source` (user / agent / quick); індекси за `started_at`, `project_id`, `task_id`. Активний час = `(ended_at ?? now) − started_at − paused_ms − (paused_at ? now − paused_at : 0)`. Активним має бути один запис; два пристрої до синку можуть запустити по таймеру — `ws.timer.current` бере найновіший за `started_at` і показує `otherActive`, чужі записи не зупиняються автоматично.
- `agent_thread` (міграція 0007, `lww`) — розмова з агентом: `title` (час — службові `created_at` / `updated_at`; кожна відповідь піднімає `updated_at`), `model?` (міграція 0009, W8a: перевизначення моделі розмови `gemini:<id>` / `groq:<id>`; null — глобальна модель чату з `ws_setting`).
- `agent_message` (`lww`) — `thread_id`, `role` (user / assistant / tool; `tool` — службова подія розмови, напр. «Користувач підтвердив: …», не сирий вихід інструмента), `text`, `seq` (порядок у розмові: мс UTC, строго зростає), `trace_json` (JSON `TraceEntry[]`: рядки активності інструментів, ліміт, помилка моделі), `proposal_ids_json` (JSON `string[]`), `model?` (міграція 0009: модель, що відповідала, — `gemini:<id>` / `groq:<id>` / `demo`; null — повідомлення користувача, події й старі рядки); індекс (`thread_id`, `seq`). `answer_of?` і `answer_json?` (міграція 0011, W8b) — повідомлення користувача «Обрано: …» є відповіддю на питання `agent_question`: id питання й копія відповіді `{ optionIds, other?, via? }`; id такого повідомлення — `uuidv5("answer:<question>")` (одне на питання). Відповідь-помилка (квота, немає ключа) — `assistant` з порожнім `text` і `trace` типу `error`; `agent.send { retry }` її прибирає.
- `agent_proposal` (`lww`) — пропозиція агента (`ProposalStore` з `packages/commands`): `command`, `input_json`, `summary`, `reason?`, `status` (pending / applied / rejected), `decided_at?` (UTC ISO), `result_json?` (вихід команди — валідний JSON до 20 000 символів), `thread_id?`; індекс за `status`; `input_json` — до 20 000 символів. Вирішена пропозиція лишається рядком зі статусом, не видаляється.
- `agent_question` (міграція 0011, `lww`, W8b) — питання агента з варіантами (`agent.ask`, `agent.question.create`): `thread_id`, `message_id?` (повідомлення асистента з карткою), `question`, `options_json` (JSON `{ id, label, detail?, action?: { command, input }, proposal_id }[]`, 2…6; `proposalId` — пропозиція дії, створена разом з питанням), `multi`, `allow_other`, `expires_at?` (UTC ISO; типово кінець місцевого дня), `default_id?`, `status` (open / answered / expired / superseded), `answer_json?`, `answered_at?`, `origin` (agent / planner); індекс (`thread_id`, `status`). Ефективний статус — найвищий за правилом **answered > expired > superseded > open**: повідомлення-відповідь (`agent_message.answer_of`) — окремий рядок, тож відповідь з одного пристрою не губиться, навіть якщо інший пізніше записав у рядок питання «superseded»; `expires_at` у минулому — `expired` без запису (`agent.question.expire` фіксує статус і відхиляє дії).
- `ws_checkin` (міграція 0013, `append`) — «Чим я зайнятий»: `kind` (working / rest / dnd / clear), `text?` (лише working, вільний текст; агентові не віддається), `started_at`, `until` (UTC ISO), `source` (app / notification). Діє найновіший рядок за `started_at`, потім `rev`; `clear` завершує попередній.
- `agent_proposal_decision` (`append`) — журнал рішень: `proposal_id`, `status` (applied / rejected), `decided_at` (UTC ISO), `result_json?` (завжди валідний JSON; завеликий — `{"truncated":true,"chars":N,"preview":"…"}`), `note?` (`policy` — відхилено автоматично, команда поза політикою агента); id = `uuidv5("decision:<proposal>:<status>")`, індекс за `proposal_id`. Ефективний статус пропозиції — найвищий серед рядка `agent_proposal` і журналу за правилом **applied > rejected > pending**: LWW-рядок може отримати «rejected» з іншого пристрою пізніше за «applied», але журнал зберігає обидва рішення, тож «застосовано» не губиться. `decide` не перезаписує вже вирішену пропозицію. Об'єкти, створені застосуванням пропозиції (`ws_task`, `ws_project`, `ws_time_entry`, нотатка з `proposal:` у front matter), мають id `uuidv5("proposal:<id>:<n>")` — повтор на іншому пристрої до синку дає той самий рядок, і LWW зливає їх в один.

**Sport** (міграція 0008, спільна схема, як Finance; проєкт — `docs/sport/PLAN.md` «Модель даних»; вага — ціле `*_g` у грамах, кг/lb — лише відображення; час — мс UTC + `local_date` `YYYY-MM-DD`; JSON-колонки — рядки; рекорди, e1RM, обсяг і регулярність не зберігаються — похідні від `sp_set`)

- `sp_exercise` (`lww`) — `key` (`fedb:<id>` / `custom:<uuid>`), `source` (library / custom), `name`, `name_uk?`, `primary_json` / `secondary_json` (`string[]` мʼязів), `equipment?`, `mechanic?`, `mode` (reps / time / distance, типово reps), `aliases_json` (`string[]`), `increment_g?` (null — з налаштувань), `notes?`, `archived`; індекс за `key`. Для бібліотечної вправи рядок зʼявляється лише як надбудова (синонім, нотатка, крок); унікальність `key` — на читанні за найновішим `rev`.
- `sp_plan` (`lww`) — `name`, `name_uk?`, `goal?`, `source` (starter / llm / manual / agent), `status` (draft / active / archived, типово draft), `units` (kg / lb), `length_weeks`, `days_per_week?`, `weeks_json` (тижні блоку: deload, setsFactor, loadFactor, rirDelta), `progression_json` (типова прогресія), `start_date?`, `notes?`, `schema_version` (версія `lifeos.sport-plan`), `source_text?` (оригінальна відповідь ШІ, незмінна); індекс за `status`. Активний план — найновіший `rev` зі статусом `active`.
- `sp_plan_day` (`lww`) — `plan_id`, `key`, `name`, `name_uk?`, `ord`, `weekday?` (1 пн … 7 нд), `notes?`; індекс за `plan_id`.
- `sp_plan_item` (`lww`) — `day_id`, `ord`, `exercise_key`, `group_label?` (суперсет), `sets`, `reps_min?`, `reps_max?`, `duration_min_s?`, `duration_max_s?`, `rir_min?`, `rir_max?` (RPE з імпорту → RIR `10 − RPE`), `rest_s?`, `warmup_sets`, `technique?`, `load_json?` (стартова вага; null — підібрати), `progression_json?` (null — прогресія плану), `notes?`; індекс за `day_id`.
- `sp_workout` (`lww`) — `plan_id?` / `day_id?` (null — вільне тренування), `week_index?`, `title`, `local_date`, `time_zone?` (IANA), `started_at?`, `ended_at?` (мс UTC), `status` (active / done / abandoned / skipped), `session_rpe?` (1–10), `note?`, `source` (session / manual / import); індекси за `local_date`, `plan_id`.
- `sp_set` (`lww`, append-mostly) — `workout_id`, `exercise_key`, `plan_item_id?`, `ord`, `kind` (warmup / work / drop / amrap, типово work), `group_label?`, `load_g?`, `reps?`, `duration_s?`, `distance_m?`, `rir?`, `bodyweight_g?` (для вправ з вагою тіла), `completed_at?` (мс UTC); індекси за `workout_id`, `exercise_key`. Правка (опечатка у вазі) — новий `rev` того ж рядка, видалення — мʼяке (рішення 10 Sport).
- `sp_body_metric` — **append-only**: `kind` (weight / waist / chest / arm_l / arm_r / thigh / hips / neck / bodyfat), `value_int` (г для ваги, мм для обмірів, ‰ для bodyfat), `local_date`, `measured_at` (мс UTC), `note?`; індекс (`kind`, `local_date`). Виправлення — новий рядок (актуальне значення дня — найновіший `measured_at`).
- `sp_photo` (`lww`) — `local_date`, `pose` (front / side / back), `file_ref` (шлях у приватній теці додатка), `width?`, `height?`, `device_id_origin`; індекс за `local_date`. Синхронізуються лише метадані, байти — ні (рішення 9 Sport).
- `sp_setting` (`lww`) — `key`, `value_json`; id — UUIDv5 від `sp:set:<key>`, як у Finance; унікальність `key` — на читанні за найновішим `rev`.

**Локальні (не синхронізуються)**

- `local_file` — шлях до завантаженого відео/субтитрів на цьому пристрої, розмір, статус завантаження.
- `sync_outbox` — `seq` (автоінкремент), `table_name`, `row_id`, `rev`. Кілька змін одного рядка при відправці згортаються в його поточний стан.
- `local_meta` — key/value пристрою: `device_id`, `hlc_last`, `sync_cursor` (останній `server_seq`), `last_sync_at`.
- `dictionary_entry` (`word`, `pos`, `ipa`, `glosses` JSON, `translations` JSON, `rank`) і `dictionary_form` (`form` → `lemma`) — локальні, не синхронізуються; встановлений пакет записаний у `local_meta.dictionary_en` (`{built, entries, forms}`), до кінця імпорту його там немає.
- `fin_market_cache` — `key` (PK), `payload` (JSON результату провайдера), `fetched_at` (мс UTC), `source` (`nbu` / `yahoo` / `coingecko`): кеш ринку на календарний день (F8). Ключі: `quote:<security|crypto>:<SYMBOL>`, `history:<security|crypto>:<SYMBOL>:<1m|3m|6m|1y>`, `fx:<FROM>:<TO>:<YYYY-MM-DD>`. Без службових колонок, поза `SYNCED_TABLES` і `sync_outbox`; пишеться не репозиторієм, а `writeMarketCache` / `readMarketCache` / `listMarketCache` з `packages/db/src/marketCache.ts` (upsert за ключем). Будь-який рядок можна втратити — він знову прийде з мережі; нова міграція не потрібна (таблиця є з 0004).
- `ws_app_session` (міграція 0012, W8j) — використання застосунків на цьому телефоні: `pkg`, `start_ms`, `end_ms` (мс UTC), `label`; PK (`pkg`, `start_ms`), індекси за `start_ms` і `end_ms`. **Приватні дані, ніколи не синхронізуються**: без службових колонок, поза `SYNCED_TABLES` і `sync_outbox`. Пишеться не репозиторієм, а `upsertAppSessions` / `listAppSessions` / `pruneAppSessions` (`packages/db/src/appSession.ts`): повторний імпорт зливає сеанс із збереженими, які він перетинає, і нічого не вкорочує (Android пам'ятає події лише кілька днів, далі єдина копія — тут). Термін зберігання — 90 днів (змінюється). Налаштування — теж локальні, у `local_meta`: `ws.usage.settings` (`{showToAgent, retentionDays}`), `ws.usage.categories` (`{<pkg>: work|neutral|distracting}`), `ws.usage.coverage` (`{startMs, endMs}[]` — за які проміжки дані збирались).
- `settings`, CEFR-довідники (read-only), FTS5-таблиці (`fts_notes`, `fts_vocab`, `fts_lessons`).

Довгі тексти (уроки, конспекти) зберігаються **файлами** (`.md` з YAML front matter: `id`, `lesson_id`, `rev`) у каталозі даних додатку, а в БД — посилання й FTS-індекс.

---

## 5. Синхронізація

### Канал 1 — рядки (Google Sheets через GAS)

```
Пристрій                                        GAS Web App (doPost)
  │  POST {v, apiKey, deviceId, cursor,           │
  │        changes:[{table,row}] ≤ 500}            │
  │ ─────────────────────────────────────────────▶ │ LockService.getScriptLock()
  │                                                │ для кожної зміни:
  │                                                │   append-only таблиця → appendRow
  │                                                │   інакше → upsert, якщо rev новіший (LWW)
  │                                                │   рядку присвоюється server_seq++
  │  ◀───────────────────────────────────────────── │ відповідь: {changes з server_seq > cursor
  │     {ok, accepted, changes:[…], cursor, hasMore}│            і device_id ≠ мій, ≤ 1000}
  │ застосувати зміни (LWW за rev), зберегти cursor
```

- **Курсор — `server_seq`, а не час пристрою**: монотонний лічильник, який присвоює скрипт. Годинники пристроїв не впливають на те, що «пропустили».
- **LWW за `rev` (HLC)** для звичайних таблиць; **append-only** таблиці (`srs_review_log`, `assessment_attempt`, `lab_attempt`, `activity_log`, `training_attempt`, `agent_proposal_decision`, `sp_body_metric`) тільки дописуються. Поточний стан FSRS-картки — LWW, але при конфлікті можна перерахувати з логів.
- Ключ API — **у тілі запиту** (GAS не дає читати заголовки в `doPost`). Ключ — у сховищі секретів (`platform/secrets`), URL веб-додатку — у налаштуваннях.
- Протокол — zod-схеми в `packages/sync/src/protocol.ts` (`v: 1`); клієнт — `syncOnce` (обмін пачками, поки є що відправити/отримати; outbox чиститься лише після відповіді сервера).
- **Фільтр таблиць** (`syncOnce(…, { tables })`, F9): додаток з власною базою синхронізує лише свої таблиці — Finance передає `FINANCE_SYNC_TABLES` (усі `fin_*` з `SYNCED_TABLES`). Відправляються лише записи outbox цих таблиць (решта лишається в черзі, підтвердження — за точними `seq`), а чужі таблиці з відповіді не застосовуються. Курсор сервера спільний, тож база пам'ятає список своїх таблиць (`local_meta.sync_tables`): коли у фільтрі з'являється нова, усе один раз читається з початку (LWW за `rev` робить це безпечним). Study передає `syncOnce` без фільтра (поведінка без змін); Workspace — `WORKSPACE_SYNC_TABLES` (`ws_*`, `agent_*` і лише для читання `sp_plan`, `sp_plan_day`, `sp_workout`, `fin_subscription`, `fin_budget`, `fin_tx`, `fin_category`, `fin_setting`, `activity_log`, `media`, `media_episode`, `media_progress`). Sport — `SPORT_SYNC_TABLES` (усі `sp_*`). Спільний контролер (адреса, ключ, стан, помилки) — `createSyncController` у `packages/sync`; конектор у пам'яті для браузерного демо й тестів — `@study/sync/demo`. Локальний `fin_market_cache` поза `SYNCED_TABLES` і не синхронізується взагалі.
- **Типові рядки з детермінованим id** (шаблони дня, налаштування Sport), які застосунок створює сам на кожному пристрої, — через `repository.seed()`: найменший `rev`, тож свіжа установка не затирає правок чи видалення з іншого пристрою. Створені раніше й не змінені знижує `demoteSeed()`.
- Сервер: аркуш = таблиця, рядок 1 — SQL-імена колонок + `server_seq`; усі клітинки текстові (формат «@»), щоб Sheets не перетворював значення на числа/дати — типи відновлює клієнт за схемою Drizzle. Нові колонки додаються автоматично. Лічильник `server_seq` — у Script properties. Логіка злиття — чиста функція `handleSync` (`services/gas-connector/src/core.ts`), покрита тестами разом із двома «пристроями» на справжніх `packages/db` і `packages/sync`.
- Ручні правки в Google Sheets з ПК: встановлюваний тригер `onSheetEdit` дає відредагованому рядку новий `rev` (пристрій `sheet`) і `server_seq`, тож пристрої отримають зміну.
- Ліміти GAS: 6 хв на виконання, ~50 МБ на запит, 10 млн клітинок на таблицю → батчі ≤ 500 рядків; логи повторень архівуються в окрему таблицю на рік.
- Розклад: при старті, кожні 60 хв поки застосунок відкритий і при поверненні мережі; кнопка «Синхронізувати зараз» у налаштуваннях. Workspace, Sport і Study (`startAutoSync` у `packages/sync`) додатково — за хвилину після останньої зміни (у Study — після записаного перегляду чи тренування) й при поверненні в застосунок (не частіше ніж раз на 5 хв). Пізніше — при закритті/pause і WorkManager на Android.

### Канал 1б — файли нотаток (Google Drive через GAS)

`.md`-конспекти, JSON майндмап, схеми: окремі дії `files.list(since)` / `files.put` / `files.get` (base64, ≤ ~10 МБ). Конфлікт (обидві сторони змінили після спільного `rev`) — зберігаються обидві версії, друга як `<name>.conflict-<device>.md`, у UI з'являється бейдж «Конфлікт».

### Канал 2 — важкі файли (Syncthing)

Каталог `media/` додатку (відео + `.json` субтитри + кадри) — спільна папка Syncthing між ПК і телефоном. Додаток лише сканує каталог і зіставляє файли з `media_episode` за маніфестом `<episode_id>.manifest.json` поруч із відео.

---

## 6. Медіа-конвеєр

```
Каталог (TMDB / AniList / YouTube / локальні / URL / аддон-провайдери)
   └─▶ SourceProvider.resolve(episode) → {streamUrl | filePath, type: hls|mp4|youtube}
         └─▶ Плеєр (HTMLVideoElement + hls.js) ── currentTime ──▶ SubtitleEngine
Субтитри: embedded / YouTube-доріжки / Wyzie → SubDL → OpenSubtitles / WhisperX (резерв, на ПК)
   └─▶ парсер → cues JSON → токенізація → лематизація → статуси слів з vocab_word
Завантаження: ПК — yt-dlp/ffmpeg sidecar; Android — tauri-plugin-media (WorkManager)
   └─▶ media/<episode_id>.mp4 + <episode_id>.<lang>.json + manifest → Syncthing
```

- Реалізовано: `packages/media-sources` — `searchTitles` (TMDB `/3/search/multi`, `Authorization: Bearer <Read Access Token>`), `wyzieProvider` (`sub.wyzie.io/search?id&season&episode&language&key`, файл за `url`), `searchCascade` + `rank` (без позначки для глухих вище, далі популярніші; лише SRT/VTT/ASS). Мережа — `platform.fetch` (у Tauri `tauri-plugin-http`, дозволені лише `api.themoviedb.org` і `sub.wyzie.io`). Ключі — `platform.secrets` (`shared/services/keys.ts`).
- `SourceProvider` — інтерфейс у `packages/media-sources`: `search`, `listEpisodes`, `resolve`, `subtitles?`. Вбудовані провайдери — тільки легальні джерела. Сторонні — аддони (JSON-маніфест + URL), що їх додає користувач; у репозиторій такі не комітимо.
- Синхронізація субтитрів: `SubtitleEngine` тримає індекс cue за `currentTime` (бінарний пошук), підтримує `offset_ms` (ручне зміщення ±).
- **Словник** (реалізовано): CI `.github/workflows/dictionary.yml` (ручний запуск або зміна `scripts/build-dictionary.mjs`) бере Kaikki English JSONL і частотний список wordfreq (топ 80 000 ASCII-слів), лишає слова зі списку й фрази з них (до 4 слів), до 3 тлумачень, до 6 українських перекладів, IPA, форми; без застарілих / діалектних / помилкових значень. Пакет `en-uk.jsonl.gz` (~170 тис. статей) — у реліз `dict-en` (не «latest»). Застосунок (`shared/dictionary`) завантажує його через `platform.fetch`, розпаковує `DecompressionStream` потоком і пише пачками (`importDictionary` у `packages/db`). Пошук `lookupWord`: фраза з наступними словами репліки (gave up on → give up) → слово й форми з Wiktionary (caught → catch, лема першою, якщо слово не набагато частіше) → правила `lemmaCandidates`. Атрибуція — у Налаштуваннях («Офлайн-словник»).
- Аналіз серії: `core/analysis` рахує % лем, що мають статус known, CEFR-розподіл і топ-N невідомих за частотою в серії.

---

## 7. ШІ (`packages/ai`)

- `AiProvider` інтерфейс: `complete(prompt, schema)` → валідована zod-відповідь. Реалізація за замовчуванням — Gemini (модель в налаштуваннях). Виклик іде через Rust-команду (ключ не потрапляє у фронтенд-логи).
- Завдання: переклад у контексті + пояснення фразових дієслів/сленгу; відповідь на питання до виділеного; вхідна діагностика (5–8 питань); генерація плану курсу (JSON-роудмап → `course.plan_json` + `mindmap_node`); виявлення `knowledge_gaps`; mastery-тести; генерація ШІ-демо (HTML+CSS+JS).
- Офлайн: запит кладеться в чергу `ai_queue`, результат підтягується, коли з'явиться мережа; UI показує «очікує мережі».
- Кешування відповідей за хешем (prompt + context) — не платити двічі за те саме слово в тому самому реченні.

---

## 8. Ізольовані веб-модулі (sandboxes)

Симулятори та ШІ-демо працюють в `<iframe sandbox="allow-scripts">` **без** `allow-same-origin`, зі строгим CSP (без мережі для ШІ-демо). Обмін — тільки `postMessage` з типізованими повідомленнями (zod) через `packages/core/bridge`:

- `sim.load(circuit)`, `sim.run()`, `sim.measure(node)` → `{voltage, current}`; `avr.loadHex(hex)`, `avr.pinLog()` — для автоперевірки завдань.
- `demo.render(html)`, `demo.result(score)` — для ШІ-демо з практичними завданнями.

Бандли збираються Vite-ом у `sandboxes/*/dist` і вбудовуються в ресурси додатку (працюють офлайн).

---

## 9. Безпека і приватність

- Секрети (ключ GAS, Gemini, TMDB, субтитри) — тільки системне сховище; ніколи в SQLite, логах чи синхронізації.
- Tauri capabilities: мінімальні дозволи на вікно (з додаткових — `core:window:allow-set-fullscreen` для плеєра на весь екран і `http:default` лише для `api.themoviedb.org`, `sub.wyzie.io`, файлів релізів репозиторію та хостів переадресації GitHub `release-assets.githubusercontent.com` / `objects.githubusercontent.com` — пакет словника); shell — лише конкретні sidecar-и з фіксованими аргументами; fs — лише каталог даних додатку + обрані користувачем папки.
- Весь вміст ззовні (субтитри, сторінки, ШІ-HTML) — недовірений: санітизація HTML уроків (DOMPurify), ШІ-демо лише в пісочниці.
- CSP вікна (`tauri.conf.json`): `frame-src https://www.youtube-nocookie.com` — лише вбудований YouTube у плеєрі (iframe з `sandbox="allow-scripts allow-same-origin allow-presentation"`, керування через postMessage; скрипт `iframe_api` у наш документ не вантажиться, повідомлення приймаються тільки від цього iframe і доменів YouTube); `worker-src 'self' blob:` — воркер hls.js. Мережеві джерела відео — лише `https:` (`media-src`, `connect-src`); пряме `http://` посилання працює в браузерній версії, але не в Tauri.
- AI Dock: доступ із WebView до файлів — лише asset-протокол для тек, вибраних системним діалогом; сканування, хешування й видалення в кошик — власні команди Rust тільки всередині цих тек; capabilities — лише `core:default`. `connect-src` пускає тільки Hugging Face (ваги моделі). Агент Pitch отримує з індексу лише те, що віддає AI Dock (ADR 0009, «Пошук для агента Pitch»). Між пристроями індекс ходить лише через вибрану власником теку Syncthing (ADR 0009, «Обмін індексом»).
- APK підписується власним keystore (зберігати поза репозиторієм).
- Зовнішні інструменти (yt-dlp) — лише з офіційного релізу з перевіркою SHA-256, у каталозі даних застосунку; процес запускається з Rust без оболонки, з перевіреними аргументами (ADR 0004).
- Capabilities оновлень: `opener:allow-open-url` лише для `https://github.com/Arburano/Pitch/releases/*`; на ПК (окремий файл `capabilities/desktop.json`) — `updater:default` і `process:allow-restart`.

### Оновлення з GitHub Releases

Пуш у гілку за замовчуванням, який змінює Study: CI збирає версію `0.1.<номер запуску>` (`scripts/release-config.mjs`) і публікує реліз `v0.1.N` з інсталятором Windows (NSIS), AppImage і `.deb` для Linux, APK і `latest.json` (`scripts/release-assets.mjs`, `scripts/publish-release.sh`). Реліз називається «LifeOS 0.1.N». У ньому ж — APK Pitch, Sport і Archive (`v0.1.N_pitch_android-arm64.apk`, `v0.1.N_sport_android-arm64.apk`, `v0.1.N_archive_android-arm64.apk`): незмінний додаток переходить з попереднього релізу зі своїм номером, а якщо змінилися лише вони, їхні APK замінюються в останньому релізі. Назви починаються з `v`, бо Study до v0.1.218 включно оновлюється з першого за абеткою `.apk`. Інсталятори AI Dock (`v0.1.N_dock_x64-setup.exe`, `…_dock_amd64.AppImage`, `…_dock_amd64.deb`) — там само, без автооновлення. Finance — лише в артефактах. APK Archive містить `youtubedl-android` (GPL-3.0): він публікується за рішенням власника, вихідний код — цей репозиторій. Реліз можна опублікувати й ручним запуском CI на гілці за замовчуванням (`apps` — які додатки зібрати). Налаштування → «Про програму» → «Оновлення»:

- **ПК** — `tauri-plugin-updater` читає `releases/latest/download/latest.json`, перевіряє підпис minisign публічним ключем, ставить інсталятор (Windows — пасивний режим NSIS) і перезапускає застосунок (`tauri-plugin-process`). На Linux оновлюється лише AppImage (`.deb` — вручну).
- **Android** — останній реліз через GitHub API, порівняння версій (`compareVersions` у `packages/core`), APK відкривається в браузері, ставить системний інсталятор. Поверх установленої версії Android ставить лише APK з тим самим підписом — тому keystore постійний.
- Локальні збірки й браузер кнопки не мають (`VITE_UPDATES=github` виставляє лише CI з ключами).

Одноразове налаштування (секрети репозиторію, Settings → Secrets and variables → Actions; у код і логи не потрапляють):

| Секрет                                                                                                                        | Звідки                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`                                                                                                   | `pnpm tauri signer generate -w study-updater.key` — вміст файлу `study-updater.key`                                                                                                                |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`                                                                                          | пароль, введений під час генерації (порожній — не створювати)                                                                                                                                      |
| `TAURI_UPDATER_PUBKEY`                                                                                                        | вміст `study-updater.key.pub` (публічний, але зручно тримати поруч)                                                                                                                                |
| `ANDROID_KEYSTORE_B64`                                                                                                        | `keytool -genkeypair -keystore debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -validity 10000 -dname "CN=Android Debug,O=Android,C=US"`, потім base64 файлу |
| `ANDROID_RELEASE_KEYSTORE_B64`, `ANDROID_RELEASE_STORE_PASSWORD`, `ANDROID_RELEASE_KEY_ALIAS`, `ANDROID_RELEASE_KEY_PASSWORD` | новий release-ключ (з 19 груд 2026): keystore у base64, паролі й alias                                                                                                                             |

**Підпис APK** (`scripts/android-signing.mjs`): усі APK — release-збірки (R8, без символів, ~17 МБ замість ~200). Гілка за замовчуванням підписує новим release-ключем, решта гілок — `ANDROID_KEYSTORE_B64`, яким підписано вже встановлені на телефоні APK. Поверх встановленого Android ставить лише той самий підпис.

**Що збирається** (`scripts/affected.mjs`): лише додатки, змінені після останнього зеленого запуску CI цієї гілки, — за графом залежностей pnpm і Cargo. Документи й тести збірки не потребують; спільне (lockfile, `ci.yml`) чи невідомий файл — збирається все. Незмінні додатки мають APK у попередніх запусках (посилання — у підсумку запуску). Вручну: Actions → CI → Run workflow → `apps`. Реліз Study виходить, лише коли змінився Study. Pitch для ПК (`pitch-desktop`: NSIS, deb, AppImage) збирається разом зі зміною Workspace й іде в той самий реліз файлами `v<версія>_pitch_*`. Його оновлення — окремий маніфест `latest-pitch.json` (ті самі ключі minisign, що в Study; `scripts/release-config.mjs apps/workspace`), кнопка — Налаштування агента → «Оновлення».

Без цих секретів CI збирає як раніше, а крок релізу пропускається. Втрата приватного ключа = нова пара ключів і одноразове ручне перевстановлення.

---

## 10. Ризики / перевірити на початку відповідних етапів

| Ризик                                                                                                                                                                          | Що зробити                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Відтворення HLS/кодеків у WebView: WebKitGTK на Linux потребує GStreamer-плагінів; Android WebView — MSE для hls.js                                                            | Spike на етапі 1 на обох платформах                                                                                    |
| Asset-протокол Tauri і перемотування великих `.mp4` (Range-запити)                                                                                                             | Spike; запасний варіант — локальний HTTP-стрімер у Rust                                                                |
| Вбудований YouTube у WebView Tauri: origin `tauri://localhost` / `http://tauri.localhost` без звичного Referer — YouTube може відмовити («Video unavailable», помилки 152/153) | Перевірити на ПК і Android; запасний варіант — відтворення потоку, отриманого `yt-dlp` / NewPipe, у власному `<video>` |
| FFmpegKit знятий з підтримки                                                                                                                                                   | Обрати форк / Media3 Transformer / власне склеювання сегментів                                                         |
| YouTube-екстрактори ламаються при змінах YouTube                                                                                                                               | Оновлюваний sidecar `yt-dlp`; NewPipeExtractor — версія в одному місці, легко оновити                                  |
| Ліцензії частотних/CEFR-списків (Oxford)                                                                                                                                       | Почати з NGSL/CEFR-J, Oxford — тільки за дозволом                                                                      |
| CircuitJS1 — GPL-2.0                                                                                                                                                           | Для особистого використання ок; при публікації — врахувати копілефт                                                    |
| Розміри: словник ~40 МБ, GLB ~8–15 МБ                                                                                                                                          | Завантажувати при першому запуску, не в APK                                                                            |
