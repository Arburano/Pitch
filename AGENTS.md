# AGENTS.md — Study App

Інструкції для ШІ-агентів (Claude Code, Codex, Cursor тощо), які працюють у цьому репозиторії. Читай цей файл повністю перед будь-якою зміною.

## Що це за проєкт

Персональний навчальний додаток **для ПК (Windows/Linux) і Android 13** з однієї кодової бази, офлайн-перший, із синхронізацією між пристроями раз на годину. Не для сторів — APK ставиться вручну, використовує одна людина.

Розділи: **Сьогодні** · **Книги** (свої документи: читалка, цитати, нотатки) · **Курси** (LLM, електроніка, анатомія, психологія) · **Мови** (відео й пісні з клікабельним текстом, словник, FSRS) · **Мозок** (вправи й перевірка здібностей) · **Прогрес**. План і стан — [`docs/study/PLAN.md`](docs/study/PLAN.md).

## Документація — джерело правди

| Що                                                             | Де                                                                                                                           |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Стек, структура, модель даних, синхронізація, безпека          | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)                                                                               |
| Дизайн-система, layout-класи, shell-и, жести, хоткеї           | [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)                                                                             |
| Кожен екран у режимах ПК / телефон вертикально / горизонтально | [`docs/SCREENS.md`](docs/SCREENS.md)                                                                                         |
| Етапи і чекліст                                                | [`docs/ROADMAP.md`](docs/ROADMAP.md)                                                                                         |
| Токени (кольори, шрифти, відступи, радіуси, рух)               | [`packages/ui/src/styles/tokens.css`](packages/ui/src/styles/tokens.css)                                                     |
| Макети (HTML Stitch) і скріншоти                               | [`design/reference/`](design/reference)                                                                                      |
| Що власник має зробити / перевірити сам (ключі, пристрої)      | [`БОРГИ.md`](БОРГИ.md)                                                                                                       |
| Екосистема LifeOS: 6 додатків, межі, агент, акценти            | [`docs/ECOSYSTEM.md`](docs/ECOSYSTEM.md)                                                                                     |
| UI-бібліотеки й Dither Kit                                     | [`docs/UI_LIBRARIES.md`](docs/UI_LIBRARIES.md)                                                                               |
| Перенесення Share-Archive (карта, правила, рішення)            | [`docs/port/`](docs/port)                                                                                                    |
| Задачі для агентів-виконавців: картки, звіти, рев'ю, дошка     | [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md), [`tasks/README.md`](tasks/README.md), [`tasks/BOARD.md`](tasks/BOARD.md) |

Якщо твоя зміна суперечить документу — спершу онови документ (або додай ADR у `docs/adr/`) і поясни чому, потім код.

## Стек (коротко)

Tauri v2 (Rust) · React 19 + TypeScript strict + Vite · TanStack Router + Query · Zustand · Tailwind CSS v4 на CSS-змінних токенів · Radix UI + vaul · SQLite (rusqlite-команди, у браузері sql.js) + Drizzle ORM + FTS5 · zod · hls.js · ts-fsrs · Cytoscape.js · three.js · CodeMirror 6 · avr8js + @wokwi/elements, CircuitJS1 · Google Apps Script + Sheets/Drive (синхронізація) · Syncthing (відео) · Gemini через абстракцію `AiProvider` · pnpm workspaces · Biome · Vitest · Playwright.

## Структура

```
apps/app/            Tauri-застосунок: src/ (React), src-tauri/ (Rust, міграції, capabilities)
  src/routes/        тонкі маршрути — тільки склеюють фічі
  src/features/      вертикальні модулі: home, languages, player, brain, progress, settings
  src/platform/      адаптери до Tauri (db, fs, media, sync, secrets) + mock-реалізації
apps/workspace/      додаток **Pitch** (задачі, проєкти, нотатки, агент; колишня назва — Workspace, технічні імена старі), порт 1450
apps/archive/        Archive (перенесений Share-Archive): окремий Tauri-додаток, data-app="archive", порт 1430
apps/dock/           AI Dock (ПК і Android): пошук за змістом і чистка файлів (ADR 0009), порт 1470
packages/search      вектори, пошук, дублікати, черга індексації (без React/Tauri)
apps/cli/            CLI `life` для агента на ПК: команди всіх модулів з packages/commands
modules/inbox        команди архіву (inbox.*) поверх packages/vault — без UI
packages/vault       файловий vault `Inbox/` (формат Share-Archive): записи, кошик, теми, джерела, VTT
packages/commands    defineCommand, Registry, пропозиції агента, генератор CLI й інструментів
packages/ui          дизайн-система: примітиви, ScreenShell, Sheet, useLayoutClass
packages/core        чиста логіка без React/Tauri: субтитри, токенізація, лематизація,
                     CEFR-аналіз, FSRS, W3C-якорі, розблокування мапи, HLC, bridge-протокол
packages/body3d      3D-тіло: модель BodyParts3D (CC BY 4.0), пози, рух вправ, постава; React-компоненти в `./view` (ADR 0005)
packages/db          Drizzle-схема, міграції, репозиторії
packages/sync        протокол синхронізації (zod), outbox/pull, LWW
packages/ai          AiProvider, промпти, офлайн-черга, схеми відповідей
packages/books       EPUB, FB2, DOCX, PDF, MD, TXT → розділи з блоків звичайного тексту (формат — packages/core/src/books)
packages/courses     готові курси Study: уроки текстом із розміткою, питання, картки, формули інтерактивів (ADR 0007)
packages/media-sources  SourceProvider + вбудовані легальні провайдери, субтитри, TMDB/AniList
sandboxes/*          ізольовані iframe-бандли: circuitjs, avr, gerber, ai-demo
plugins/tauri-plugin-media  Kotlin (Android): NewPipeExtractor, завантаження, WorkManager
plugins/lifeos-notify       Android: шторка (таймер, одна поточна задача, нагадування); Workspace і Sport
plugins/lifeos-files        Android: спільна тека LifeOS через системний вибір теки (SAF)
plugins/lifeos-usage        Android: сеанси використання застосунків для звіту дня (лише на пристрої)
plugins/lifeos-focus        Android: план на сьогодні поверх вибраних застосунків на час задачі (вікно + foreground service); лише Workspace
plugins/lifeos-archive       лише читання: що нового в Archive (Android — RecentItemsProvider в Archive, ПК — тека Inbox); Workspace
plugins/lifeos-ytdlp        yt-dlp для Archive: ПК — програми з системи, Android — youtubedl-android (GPL-3.0)
services/gas-connector      Google Apps Script конектор (TypeScript + clasp)
```

### Межі залежностей (порушувати не можна)

- `routes → features → packages/* → platform`.
- Інші додатки екосистеми (`apps/archive`, згодом Finance, Sport, Workspace, Agent) — за тими ж правилами; предметна логіка — у `modules/<name>` (команди через `defineCommand`), бо її викликають і UI, і CLI `life`, і агент. Карта додатків — `docs/ECOSYSTEM.md`.
- Фічі **не імпортують одна одну**. Спільне — у `packages/*`.
- `packages/core` — без React, Tauri, DOM-специфіки; 100% покривається unit-тестами.
- Доступ до Tauri API (`@tauri-apps/*`) — **тільки** з `apps/app/src/platform/`. Для кожного адаптера є mock, щоб фронтенд запускався в браузері (`pnpm dev:web`) і в Playwright.
- Сторонній/недовірений код (симулятори, ШІ-демо) — тільки в `sandboxes/` через iframe без `allow-same-origin`, обмін через типізований `postMessage`.

## Правила UI (обов'язково)

1. **Тільки токени.** Жодних сирих hex, px-шрифтів чи `box-shadow` у компонентах. Кольори/шрифти/радіуси — з `tokens.css` через Tailwind-тему.
2. **Колір — лише для сигналів і акценту додатка:** статуси слів (`--c-word-learning` жовтий, `--c-word-unknown` синій + підкреслення), свіжість вузлів мапи 1/2/3, прогрес тіла, а також `--c-accent` (основна дія, активний стан, діаграми). Акцент залежить від `data-app` на `<html>` (див. `docs/ECOSYSTEM.md`), а в Study — ще й від розділу (`data-world`: синій, червоний, жовтий або зелений світ, ADR 0006 і 0007). Увесь інший UI — монохромний.
3. **Кожен екран — у трьох режимах.** Перед реалізацією екрана відкрий його розділ у `docs/SCREENS.md`. Екран збирається з `ScreenShell` і слотів (`header`, `context`, `primary`, `secondary`, `tertiary`); shell сам розкладає їх для `compact` / `compact-landscape` / `medium` / `expanded`. Не роби окремі «мобільні» копії компонентів.
4. **Структура layout — у JS** (`useLayoutClass`), дрібні стилі — CSS-варіантами (`compact:`, `landscape:`, `expanded:`, `touch:`). Не рендери кілька layout-ів з `display:none`.
5. **Тимчасові панелі** (інспектор слова, деталі вузла/органу) — через `Sheet`: колонка (expanded) → side sheet (medium / landscape) → bottom sheet (compact). Шторка ніколи не перекриває відео повністю.
6. **Дотик:** мін. зона натиску 44px при `pointer: coarse`; кожен жест має видимий кнопковий еквівалент. Хоткеї (`Keycap`) показуються лише при `pointer: fine`.
7. **Безпечні зони:** враховуй `--safe-*` (Android edge-to-edge, виріз камери в landscape).
8. **Мова UI обирається в налаштуваннях: українська (за замовчуванням) і англійська.** Жодного тексту хардкодом у JSX — тільки `t("ключ")`. Словники: `apps/app/src/shared/i18n/uk.ts` (еталон, задає тип `Messages`) і `en.ts` (той самий тип — TypeScript не дасть пропустити ключ). Новий рядок = ключ в обох файлах. Мова інтерфейсу ≠ мова навчального контенту (субтитри, леми) і ≠ мова перекладу в інспекторі слова (окреме налаштування). Метадані — `MetaLabel` (PT Mono UPPERCASE).
9. **Стани:** кожен екран має `loading` (скелетони), `empty`, `offline`, `error`.
10. **Продуктивність плеєра:** тап по слову → пауза + підсвітка ≤ 100 мс; не ререндерити весь рядок субтитрів на кожен `timeupdate`.

## Правила даних і синхронізації

- Кожна синхронізована таблиця має `id` (UUIDv7), `created_at`, `updated_at`, `rev` (HLC), `device_id`, `is_deleted`. Писати в БД **тільки через репозиторії** `packages/db` — вони оновлюють `rev` і додають рядок у `sync_outbox`.
- Ніколи не видаляй рядки фізично в синхронізованих таблицях — `is_deleted = 1`.
- Append-only таблиці (`srs_review_log`, `assessment_attempt`, `lab_attempt`, `activity_log`, `training_attempt`) — тільки INSERT.
- Зміна схеми = нова міграція Drizzle (`pnpm --filter @study/db generate`) + оновлення `docs/ARCHITECTURE.md` §4. Нова синхронізована таблиця — ще й запис у `SYNCED_TABLES` (`packages/db/src/tables.ts`), а append-only — у `APPEND_ONLY` конектора. Нові колонки конектор додає в аркуш сам.
- Курсор синхронізації — `server_seq` від GAS, не час пристрою.
- Довгі тексти (уроки, конспекти) — файли `.md` з YAML front matter; у БД лише посилання + FTS.

## Безпека

- Секрети (ключі GAS, Gemini, TMDB, субтитрів) — тільки системне сховище через `platform/secrets`. Ніколи в коді, SQLite, логах, синхронізації чи комітах. `.env` не комітимо.
- Tauri capabilities — мінімальні; новий дозвіл = коментар, навіщо.
- Зовнішній HTML — через DOMPurify; ШІ-згенерований код — тільки в `sandboxes/ai-demo`.
- **Не додавай у репозиторій скрейпери піратських сайтів.** Вбудовані джерела — локальні файли, прямі URL, YouTube, власні медіасервери. Сторонні провайдери підключаються користувачем як аддони поза репозиторієм.

## Команди

Тримай цей розділ актуальним, коли додаєш скрипти.

```bash
pnpm install
pnpm dev:web          # фронтенд у браузері з mock-платформою (http://localhost:1420)
pnpm tauri dev        # десктоп-вікно (Linux: потрібні libwebkit2gtk-4.1-dev тощо)
pnpm tauri android init   # один раз, потрібні Android SDK + NDK
pnpm tauri android dev
pnpm test             # vitest для всіх пакетів
pnpm lint             # biome check + tsc для всіх пакетів
pnpm build:web        # typecheck + vite build → apps/app/dist
pnpm --filter @study/archive dev          # Archive у браузері з mock-vault (http://localhost:1430)
pnpm --filter @study/archive tauri dev    # Archive як десктоп-вікно
pnpm --filter @study/finance dev          # Finance у браузері з mock-базою sql.js і демо-даними (http://localhost:1440)
pnpm --filter @study/finance tauri dev    # Finance як десктоп-вікно (SQLite: <app data>/finance.sqlite)
pnpm --filter @study/finance tauri android build --apk --debug --target aarch64   # APK Finance (gen/android закомічений; потрібні Android SDK + NDK)
node apps/finance/e2e/screens.mjs        # скріншоти Finance у 3 в'юпортах + сценарії бюджету, підписок, заощаджень і налаштувань (синхронізація з демо-конектором, експорт); ONLY=settings,settings-flow,ops-flow,transfer-flow,analytics-flow,subs-details,sell-flow — частина (потрібен `pnpm --filter @study/finance preview`, порт 4440)
pnpm --filter @study/workspace dev        # Workspace у браузері з mock-базою sql.js і демо-проєктами (http://localhost:1450)
pnpm --filter @study/workspace tauri dev  # Workspace як десктоп-вікно (SQLite: <app data>/workspace.sqlite, нотатки: ~/Documents/LifeOS/Notes, ключ Gemini — системне сховище ключів)
pnpm --filter @study/workspace tauri android build --apk --debug --target aarch64   # APK Workspace (gen/android закомічений; потрібні Android SDK + NDK)
cargo clippy --manifest-path apps/workspace/src-tauri/Cargo.toml -- -D warnings
node apps/workspace/e2e/screens.mjs       # скріншоти Workspace у 3 в'юпортах + сценарій швидкого додавання (потрібен `pnpm --filter @study/workspace preview`, порт 4450); ONLY=<частини> — лише вибрані сценарії
pnpm --filter @study/sport dev            # Sport у браузері з mock-базою sql.js і демо-даними: план «Верх/Низ» + 20 тижнів історії (http://localhost:1460)
pnpm --filter @study/sport preview        # зібраний Sport для скріншотів (порт 4460; спершу `pnpm --filter @study/sport build`)
node apps/sport/e2e/screens.mjs           # скріншоти Sport у 3 в'юпортах + сценарій сесії (почати → підхід → відпочинок → диски → суперсет → завершення) у artifacts/sport; годинник сторінки закріплений (SPORT_NOW, типово пн 2026-12-14 10:00 Київ); ONLY=train,session,plan-edit,plan-empty,plan-import,body-flow,sync — частина, VP=compact|landscape|expanded — один розмір (запускай три паралельно)
pnpm --filter @study/sport tauri dev      # Sport як десктоп-вікно (SQLite: <app data>/sport.sqlite, без демо-даних)
pnpm --filter @study/sport tauri android build --apk --debug --target aarch64   # APK Sport (gen/android закомічений; потрібні Android SDK + NDK; у CI — джоб sport-android)
cargo clippy --manifest-path apps/sport/src-tauri/Cargo.toml -- -D warnings
pnpm --filter @study/dock dev             # AI Dock у браузері з демо-бібліотекою (http://localhost:1470)
pnpm --filter @study/dock tauri dev       # AI Dock як десктоп-вікно
node apps/dock/e2e/screens.mjs            # скріншоти AI Dock у 3 в'юпортах + пошук і чистка (потрібен `pnpm --filter @study/dock preview`, порт 4470)
MODEL_CACHE=<тека> node apps/dock/e2e/model.mjs  # справжня модель у Chromium (потрібен dev; без MODEL_CACHE тягне ваги з Hugging Face)
cargo test --manifest-path apps/dock/src-tauri/Cargo.toml
pnpm life help                            # CLI агента; LIFE_INBOX=<тека Inbox> pnpm life inbox list --since today
LIFE_GEMINI_KEY=… LIFE_GROQ_KEY=… pnpm life inbox process # обробити нові записи на ПК: сторінки → транскрипція (Groq, ключ необов'язковий) → Gemini (підсумок, теми) → переклад; LIFE_TRANSLATE_TO (uk|en, типово uk), LIFE_TRANSLATE_KEEP (мови через кому, типово uk,en,ru); ключі лише в змінних середовища
LIFE_GEMINI_KEY=… pnpm life inbox translate # лише прохід перекладу записів іншими мовами (ті самі LIFE_TRANSLATE_*)
LIFE_TG_URL=… LIFE_TG_KEY=… pnpm life inbox telegram pull  # забрати пости з Telegram-бота (services/tg-inbox)
LIFE_GEMINI_KEY=… pnpm life inbox research --question "…"   # що архів знає і чого бракує: веб-пошук + Gemini (LIFE_KEENABLE_KEY — необов'язковий)
LIFE_GEMINI_KEY=… pnpm life inbox factcheck --id <id>      # перевірка фактів запису (або --text "…"); теми local-only відхиляються
pnpm life inbox news refresh [--force]                    # прочитати джерела новин у локальний кеш (~/.config/lifeos/news.json, не Inbox/); свіжий кеш (<30 хв) пропускається
LIFE_GEMINI_KEY=… pnpm life inbox digest --period day [--language uk] [--refresh]  # AI-дайджест новин за період: hours4|day|week|month
pnpm life inbox backup --path ~/share-archive.zip --yes    # zip Inbox/ за політикою пристрою (розділ backup у ~/.config/lifeos/config.json: теми, ліміти, maxBytes), потоково; без *.tmp, *.partial, .cache/
pnpm life inbox backup --auto --yes                       # для планувальника: лише якщо backup.auto і минув backup.every; пише в backup.folder (типово ~/Documents/ShareArchive/Backups), лишає backup.keep копій, записує lastBackupAt
# cron (щогодини): 0 * * * * cd ~/Pitch && pnpm life inbox backup --auto --yes
# Windows: schtasks /Create /SC HOURLY /TN LifeBackup /TR "cmd /c cd /d %USERPROFILE%\Pitch && pnpm life inbox backup --auto --yes"
pnpm life inbox restore --path ~/share-archive.zip         # відновити з zip: нічого не перезаписує
pnpm life inbox trash list|restore --id <id>|empty [--olderThanDays 30]  # кошик (записи живуть 30 днів)
pnpm life finance tx add --amount 120 --kind expense --category Продукти --account Картка --yes  # Finance на ПК: власна база ~/.config/lifeos/finance.sqlite (LIFE_FINANCE_DB), міграції й finance.setup при першому відкритті; назви рахунків/категорій без регістру; без --yes — пропозиція; пояс — LIFE_TZ або пристрою
pnpm life finance tx list --month 2026-12 | summary month | account list | category list | settings get   # читання; `life help finance` — усі команди й прапорці
pnpm --filter @study/tg-inbox build       # services/tg-inbox/dist/Code.js — бот на Apps Script
pnpm --filter @study/cli build            # apps/cli/dist/life.mjs — один файл для PATH на ПК
node scripts/task.mjs new|open|verify|close <id>   # картки задач для субагентів (скіли delegate, port)
node scripts/build-exercises.mjs [--input <file>]  # бібліотека вправ Sport: закріплений free-exercise-db (sha256) → modules/sport/data/exercises.json + instructions.json; фото не беремо; uk.json пишемо руками
pnpm --filter @study/sport-module test    # тести модуля Sport (логіка й команди sport.*)
pnpm --filter @study/db generate          # нова міграція після зміни packages/db/src/schema.ts
pnpm --filter @study/gas-connector build  # services/gas-connector/dist/Code.js для Apps Script
node scripts/affected.mjs [all|<app>,…]    # CI: які додатки змінилися після останнього зеленого запуску гілки (збираються лише вони)
node scripts/android-signing.mjs <app-dir> # CI: підпис release-APK: main — новий ключ, решта гілок — попередній (docs/ARCHITECTURE.md, «Оновлення»)
node scripts/check-xml.mjs                 # XML Android-плагінів і gen/android: чи добре сформований (частина `pnpm lint`; без нього помилку видно лише у збірці APK)
node --test scripts/*.test.mjs             # тести цих скриптів
node design/icons/render.mjs <тека> [сцени…] && node design/icons/build.mjs <тека> [app sport …]  # іконки додатків: 3D-предмети → усі розміри, шари Android, favicon; написи на табло — design/icons/scales.mjs; предмет Study рендерить Blender: ART_TMP=<тека> python design/icons/study.py study (або взяти готовий design/icons/study.webp як <тека>/study.png)
node scripts/release-config.mjs           # CI: версія 0.1.<run> і ключ оновлень у tauri.conf.json
node scripts/release-assets.mjs <in> <out> # CI: файли релізу + latest.json для updater
# CI (dictionary.yml): пакет словника EN → UK з Kaikki + wordfreq-списку → реліз dict-en
curl -sL https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz | gunzip | node scripts/build-dictionary.mjs out.jsonl.gz words.txt
VITE_DICTIONARY_URL=http://127.0.0.1:8765/en-uk.jsonl.gz pnpm build:web   # словник з локального сервера (потрібен CORS)
cargo clippy --manifest-path apps/app/src-tauri/Cargo.toml -- -D warnings

# Скріншоти UI у трьох в'юпортах + помилки консолі (preview має бути запущений):
pnpm --filter @study/app preview &
node apps/app/e2e/screens.mjs      # сценарії Study зі скріншотами (потрібні preview і ffmpeg); ONLY=player,songs,books,courses,demos,recall,brain,session,check,quicktest,reading, VP=compact|landscape|expanded, OUT=…
pnpm screenshots                   # усі основні маршрути, OUT=artifacts/screens
UI_LOCALE=en pnpm screenshots /settings
```

Вітрина компонентів: маршрут `/dev/ui` (три панелі — перевірка ScreenShell у всіх режимах).

## Як працювати

- Перед кодом: прочитай відповідний розділ `SCREENS.md` / `ARCHITECTURE.md` і подивись скріншот у `design/reference/screenshots/`.
- Невеликі вертикальні зрізи: фіча працює на всіх трьох layout-класах і на mock-платформі, з тестами логіки в `packages/core`.
- UI-зміну перевіряй скріншотами Playwright у трьох в'юпортах: **390×844** (compact), **844×390** (compact-landscape), **1440×900** (expanded).
- Нову залежність додавай лише з причиною; перевіряй ліцензію (особливо датасети: словники, CEFR-списки, 3D-моделі).
- Усе, що може зробити чи перевірити лише власник (секрети, ключі, тест на Windows / Android, рішення), — дописуй у `БОРГИ.md`; закрите — прибирай.
- Коміти — англійською, в імперативі (`player: add swipe to repeat cue`). Документацію пиши українською.
- Не вигадуй API бібліотек — перевіряй документацію/типи, особливо для Tauri v2 (API відрізняється від v1).
