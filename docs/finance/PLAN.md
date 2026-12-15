# Finance — план збірки

Дизайн: `design/finance/` (затверджено: v1 + «Операції v2» з вкладками Витрати | Доходи і плавними градієнтами, акцент — блакитно-бірюзовий з градієнтом «шапки»). Екрани: `docs/finance/SCREENS.md`.

## Архітектура

- **`apps/finance`** (`@study/finance`) — окремий Tauri v2-додаток за зразком `apps/archive`: `data-app="finance"`, порт dev **1440**, `src/platform/{index,mock,tauri}.ts` → `FinancePlatform { mock, openSql(), deviceKind, http }`; mock — sql.js (як `apps/app/src/platform/webSql.ts`) з демо-даними.
- **`modules/finance`** (`@study/finance-module`) — команди `defineCommand` (`finance.tx.*`, `account.*`, `category.*`, `sub.*`, `budget.*`, `summary.month`, `analytics.*`, `networth`, `market.*`, `settings.*`, `setup`). Один шлях виклику для UI (`Registry.invoke`), CLI `life finance …` і агента (`toolDefinitions("finance")`, мутації — пропозиції).
- **Запис — лише через `createRepository`** з `packages/db` (rev, `sync_outbox`, м'яке видалення); читання агрегатів — Drizzle.
- **Гроші** — `amount_minor` (ціле) + `currency` (ISO 4217; крипта — експонента 8). Кожна операція зберігає знімок `base_amount_minor` і `fx_rate`, тож історія не «пливе» від нових курсів. `local_date` (YYYY-MM-DD) зберігається явно для групування по днях/місяцях.
- **Ринок** — інтерфейс `MarketData { quote, history, fxRate }`; Yahoo (неофіційний, без ключа) + запасний провайдер; кеш на календарний день у локальній таблиці `fin_market_cache`; кожен результат має `asOf` і `source`. Запити — лише через Tauri `plugin-http`; у браузерному mock — фікстури.

## Модель даних (`packages/db/src/schema.ts`, розділ «Finance», `...syncColumns()`)

`fin_account`, `fin_category`, `fin_tx`, `fin_subscription`, `fin_budget`, `fin_holding`, `fin_setting` — синхронізовані (LWW); `fin_market_cache` — локальна. Поля — у задачі F1 (`tasks/finance-schema/card.json`). Унікальність `fin_budget` (місяць+категорія) і `fin_setting` (ключ) — на читанні за найновішим `rev`, не SQL-індексом (LWW + м'яке видалення).

## Рішення (ухвалено, 13 груд 2026)

1. Акцент Finance — блакитно-бірюзовий (`cyan`) і градієнт «шапки» `--g-hero`; Agent отримує `green`.
2. Категорійна палітра `--c-cat-1..8` переходить у `tokens.css` як виняток правила 2 для діаграм і міток категорій (у задачі F3, з рядком у DESIGN_SYSTEM).
3. Плавні градієнти — на всіх графіках Finance (Огляд, Аналітика, Операції).
4. Нагадування про підписки: зараз — `life finance sub due` + `notify.send` і банер у додатку при запуску; локальні сповіщення Android — коли буде плагін `notify`.
5. Курси: НБУ (офіційний курс гривні, без ключа) — основне джерело, Yahoo FX — запасне; ручний курс в операції завжди можливий.
6. CLI на ПК має власну базу `~/.config/lifeos/finance.sqlite` (`LIFE_FINANCE_DB`), синхронізується через GAS як і додаток; спільного файлу з десктоп-додатком немає (блокування).
7. Кожен додаток синхронізує лише свої таблиці (фільтр таблиць у `syncOnce`) — вирішується в F9.
8. `db.rs` поки копіюється з `apps/app`; спільний Rust-крейт — окреме рішення, коли з'явиться третій SQLite-додаток.
9. Пропозиції агента в інтерфейсі Finance — пізніше.
10. (F0) Міграції `@study/db` вбудовані в `packages/db/src/migrations.gen.ts` (генерує `scripts/embed-migrations.mjs`, входить у `pnpm --filter @study/db generate`; окремо — `embed`), без `import.meta.glob` — пакет імпортується з Vite, tsx і esbuild. Тест `migrations.test.ts` падає, якщо згенерований файл розійшовся з `migrations/*.sql`. Node-виконавець (`node:sqlite`) — `@study/db/node`; у браузерний бандл не потрапляє, бо `index.ts` його не реекспортує.
11. (F2) `modules/finance`: валюта операції = валюта рахунку (`fin_tx.currency` береться з рахунку), `fx_rate` — десятковий рядок «базової валюти за 1 одиницю» (`"1"` для базової), знімок курсу при редагуванні не змінюється, поки та сама валюта. Крипта (BTC/ETH/USDT) — експонента 8. Базова валюта (`fin_setting` `baseCurrency`, типово UAH) не змінюється, коли вже є операції. Деталі — `tasks/finance-module-core/notes.md`.
12. (F2) Типові рядки `finance.setup` мають детерміновані id — UUIDv5 (namespace `FINANCE_NAMESPACE` у `modules/finance/src/uuid.ts`, SHA-1 через WebCrypto) від ключів `fin:cat:<kind>:<name>`, `fin:acc:default`, `fin:set:<key>`; новий рядок налаштування теж отримує `fin:set:<key>`. Тож setup на двох пристроях до синку дає ті самі рядки, і LWW їх зливає. Рядок із таким id, навіть м'яко видалений, не створюється знову. Виняток з «id — UUIDv7»: `createRepository` і синхронізація версію UUID не перевіряють.
13. (F3) `apps/finance` у браузері: `src/platform/{index,mock}.ts` → `FinancePlatform { mock, deviceKind, openSql() → { executor, fresh }, resetSql? }`; mock — sql.js (як `apps/app/src/platform/webSql.ts`) із копією бази в IndexedDB (`lifeos-finance` / `finance.sqlite`; збереження через 150 мс після запису і примусово на `pagehide`/прихованні вкладки; помилка читання — екран помилки, не нова база). Пише лише одна вкладка (Web Lock `lifeos-finance-writer`), інші — лише перегляд. На старті — `openStore` (міграції `@study/db`), потім в одній транзакції `finance.setup` і, якщо немає маркера `local_meta.finance_demo_seeded`, демо-журнал (`src/shared/demo.ts`) із рахунком «Готівка» та маркером. Екрани кличуть лише `Registry.invoke` з `financeCommands` (`caller: "user"`), без прямого Drizzle. Tauri-адаптер (`platform/tauri.ts`) — F5.
14. (F3) Палітра `--c-cat-1..8` у `tokens.css`; `--c-cat-4` — зелений `#6cc28a` (блакитний зливався з cyan); у світлій темі — темніші відтінки. Тема Finance (`[data-app="finance"]`) — родина Archive: чорні поверхні, Onest; світла тема лишає свої поверхні. Гроші — `formatMoney` модуля (uk-UA, `narrowSymbol`): «28 524 ₴», символ після суми, як заведено в локалі.
15. (F5+F10) `apps/finance/src-tauri` — крейт `lifeos-finance` (`lifeos_finance_lib`), `app.lifeos.finance`, productName Finance; лише `db_execute`/`db_batch` над `<app data>/finance.sqlite` (WAL), capabilities — тільки `core:default`. `db.rs` — копія з `apps/app` (рішення 8) з відмінністю: `db_batch` — SAVEPOINT, бо в Tauri `transaction()` платформи (`finance.setup` на старті) — це `BEGIN IMMEDIATE … COMMIT` через `db_execute`, а пакети репозиторіїв усередині мають вкладатися; незавершену транзакцію, що лишилась після reload WebView (з'єднання живе в Rust), адаптер відкочує перед новою. У Tauri демо-даних немає і блокування вкладок немає (`readOnly: false`); `platform/index.ts` обирає адаптер через `isTauri()` динамічним імпортом. `gen/android` закомічений, скопійований з Archive (`app.lifeos.finance`, edge-to-edge, без Share-фільтрів, підпис release з `keystore.properties`); APK — CI-джоба `finance-android`. Десктоп-матриця CI не узагальнена (збирає й публікує лише Study з кореня) — Finance туди не додано. Іконки — `src-tauri/icons/app-icon.svg` → `pnpm tauri icon`.
16. (F4) `life finance …`: база CLI — `LIFE_FINANCE_DB` або `finance.sqlite` поруч з `config.json` (`~/.config/lifeos/`), відкривається лише для `life finance …` і `life proposals apply`; міграції при відкритті, `finance.setup` — один раз (маркер `local_meta.finance_cli_setup`). `node:sqlite` вантажиться через `require` у `apps/cli/src/sqlite.ts` (копія `createNodeExecutor`), бо статичний імпорт з `@study/db/node` esbuild підіймає на верх `dist/life.mjs` — тоді старий Node ламав би всі команди, а Node 22 друкував би ExperimentalWarning на кожну. Прапорці `--account`/`--to-account`/`--category` (назва без регістру або id) CLI перетворює на `*-id` до виклику, тож пропозиції агента зберігають id; категорія шукається в межах `--kind` (для `tx add` — expense). Пропозиції Finance лежать у тому самому `Inbox/proposals/`. Пояс — пристрою або `LIFE_TZ`.

## Задачі (по черзі)

| id                          | що                                                                                    | залежить від |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------ |
| F0 `finance-db-node`        | `@study/db` працює в Node/tsx (міграції без `import.meta.glob`)                       | —            |
| F1 `finance-schema`         | таблиці, міграція 0004, `SYNCED_TABLES`, ARCHITECTURE §4                              | F0           |
| F2 `finance-module-core`    | `modules/finance`: гроші, операції, рахунки, категорії, налаштування, `summary.month` | F1           |
| F3 `finance-app-slice`      | `apps/finance` у браузері: «Операції v2», «Огляд» з градієнтом, додавання операції    | F2           |
| F4 `finance-cli`            | `life finance …`                                                                      | F0, F2       |
| F5 `finance-tauri`          | `src-tauri`, SQLite, `gen/android`                                                    | F3           |
| F6 `finance-analytics`      | аналітика й бюджети                                                                   | F3           |
| F7 `finance-subscriptions`  | підписки, календар, нагадування                                                       | F2, F3       |
| F8 `finance-savings-market` | заощадження, інвестиції, котирування                                                  | F3, F5       |
| F9 `finance-settings-sync`  | налаштування, синхронізація, експорт                                                  | F3           |
| F10 `ci-finance-android`    | APK у CI                                                                              | F5           |
