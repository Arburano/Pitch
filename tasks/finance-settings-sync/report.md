# Звіт: finance-settings-sync

## Що зроблено

- `packages/sync`: опція `tables` у `syncOnce` (список або предикат; `src/filter.ts`). Відправляється лише outbox цих таблиць, підтвердження йде за точними `seq`, чужі таблиці з відповіді не застосовуються. Без фільтра поведінка та сама (Study). Перші тести пакета: `src/client.test.ts`, 4 тести, сервер у пам'яті.
- `modules/finance`:
  - нові налаштування `fxSource` (nbu/yahoo/manual), `remindersEnabled`, `remindDaysDefault`, `budgetAlerts`;
  - «без нагадування» = `remind_days_before = -1` (`NO_REMINDER`) без зміни схеми: `reminderAt` → null, `sub.due`/розклад таку підписку пропускають;
  - `defaultChains`/`ratesFromMarket` читають джерело курсу при кожному запиті;
  - нові команди `finance.export.csv`, `finance.backup.export`, `finance.backup.import` (злиття за id + rev, рядки пишуться з тим самим rev і потрапляють у `sync_outbox`), `finance.market.cache.status`, `finance.market.cache.clear`;
  - тести: `src/backup.test.ts`, 9 тестів.
- `apps/finance`, екран Налаштувань (`#/settings[/<розділ>]`, `features/settings/*`):
  - Гроші: базова валюта (лише поки немає операцій), джерело курсу, рахунки (усі 6 типів, архів), категорії (дерево, 8 кольорів `--c-cat-*`, 30 іконок, батько, архів, посилання на ліміти в Бюджеті);
  - Сповіщення: нагадування увімк./вимк., типове «за N днів» / «без нагадування», банер перевищення ліміту `features/budget/BudgetAlert.tsx`;
  - Дані: синхронізація, ринкові дані, експорт/відновлення;
  - мова інтерфейсу;
  - відкривається шестірнею в шапці Огляду на compact, на інших розмірах — пунктом рейки або сайдбару. На expanded два стовпці: розділи | деталі.
- Синхронізація в застосунку (`shared/sync.ts`):
  - адреса конектора — у `local_meta`, ключ — лише в `platform.secrets`. Якщо сховище недоступне, ключ тримається в пам'яті й показується попередження;
  - синхронізація на старті, щогодини, поки застосунок відкритий, і кнопкою; після чужих змін екрани перечитуються; помилка показується як «Остання: помилка · Повторити»;
  - браузерне демо працює з конектором у пам'яті (`platform/demoSync.ts`, ключ `demo-key`), мережі немає.
- Tauri:
  - `src-tauri/src/secrets.rs`: keyring (копія з Workspace, сервіс `app.lifeos.finance`, whitelist `gas.key`);
  - `src-tauri/src/files.rs`: `export_save`/`import_pick` — діалог і файл через plugin-dialog/plugin-fs лише з Rust. У capabilities немає `dialog:*`/`fs:*`;
  - http scope доповнено `script.google.com/macros/s/*` і `script.googleusercontent.com/macros/echo*`; кожен дозвіл пояснено в description.
- `AccountForm` і спільні шматки форм перенесено в `shared/` (тепер ними користуються і «Заощадження», і «Налаштування»). У редакторі підписки з'явився варіант «без нагадування», а нова підписка бере типове значення з налаштувань.
- Документація: `docs/finance/PLAN.md` (рішення 20, оновлено рішення 7), `docs/finance/SCREENS.md` (навігація, розділ «Стан реалізації (F9)»), `docs/ARCHITECTURE.md` §5 (фільтр таблиць), `AGENTS.md` (screens.mjs), `БОРГИ.md` (дві перевірки й одне рішення), `tasks/finance-settings-sync/notes.md` (розділи «Рішення» і «Перевірити власнику»).
- Перевірки:
  - `node scripts/task.mjs verify finance-settings-sync` — PASS (65 файлів, 0 поза scope);
  - `pnpm lint` — 0 (лишилося одне старе попередження в `packages/ui/src/styles/tokens.css`);
  - `pnpm test` — 129 файлів, 1291 тест;
  - `cargo clippy -D warnings`, `cargo test` (5) і `cargo fmt --check` для `apps/finance/src-tauri` — зелені;
  - `node apps/finance/e2e/screens.mjs` (усі маршрути й сценарії) — «no console errors». Скріншоти — `artifacts/finance/settings*.png`.

## Відхилення від картки

- CLI `life finance sync` не додано: `apps/cli` поза scope, і CLI потрібні власні ключ і URL.
- Файли в Tauri зберігаються не через JS-плагіни dialog/fs, а через дві власні Rust-команди: так scope ще вужчий.

## Що не зроблено / ризики

- Справжній GAS, системне сховище ключів і діалоги на Windows, Linux та Android тут не перевірені — їх винесено в `БОРГИ.md`.
- Не зроблено «3 пристрої» з макета (конектор не повертає список пристроїв), сповіщення Android про перевищення ліміту (є лише банер) і синхронізацію у фоні або при поверненні мережі.
- Збірка до F9 на іншому пристрої для `remind_days_before = -1` покаже нагадування на день після списання, тому пристрої варто оновити разом.
- Якщо Study й Finance використовують один конектор, Study (без фільтра) затягне `fin_*` рядки у свою базу. Це нешкідливо, але дублює дані.

## Як перевірити вручну

`pnpm --filter @study/finance build && pnpm --filter @study/finance preview`, далі `http://localhost:4440/#/settings`:
1. Синхронізація: адреса `https://script.google.com/macros/s/x/exec` і ключ `wrong` дають «Остання: помилка · Повторити»; ключ `demo-key` дає «Остання: щойно».
2. Експорт: CSV і JSON завантажуються; «Відновити з копії» з тим самим JSON показує «Додано 0, оновлено 0, без змін N».
3. Сповіщення: «Без нагадування» → нова підписка має «без нагадування».

Скріншоти — `artifacts/finance/settings*.png`.

## Питання до оркестратора

Рішення власника зібрано в `БОРГИ.md` → «Вирішити» → «Finance: налаштування (F9)»: чи підходить `-1` як «без нагадування», адреса конектора окремо на кожному пристрої, «Вручну» лише для операцій і підписок, і чи потрібна `life finance sync`.
