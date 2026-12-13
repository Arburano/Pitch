# finance-app-slice — звіт

**Виправлення після ревʼю** (`review.md`, 7 пунктів): `PRAGMA foreign_keys` знову ставиться після кожного `export()`; `flush()` на `pagehide`/`beforeunload`/`visibilitychange`; помилка читання IndexedDB тепер показує екран помилки (без сіду й перезапису); друга вкладка — лише перегляд (Web Lock, банер, `ReadOnlyError`); `finance.setup` + сід + маркер `finance_demo_seeded` — одна транзакція; px у Огляді замінено на `--inspector-w` / `h-30`; jsdoc у `format.ts` виправлено на «3 640 ₴»; тост з'являється після закриття шторки; графік витрат — наростаючий підсумок (пік оренди більше не сплющує графік), осі з кроками 4/6/8. Логіку збереження винесено в `platform/sqlPersist.ts` + 4 тести (FK після збереження, `flush`, атомарність транзакції, read-only).

**Зроблено.** Новий додаток `apps/finance` (`@study/finance`, Vite + React 19, порт 1440, `<html data-app="finance">`, за зразком `apps/archive`): sql.js mock-база з копією в IndexedDB (дані переживають reload), міграції `@study/db` через `openStore`, `finance.setup` на кожному старті, демо-журнал на свіжій базі; усі виклики — `Registry.invoke(financeCommands)`. Екрани в `AppShell` + `ScreenShell` (compact / compact-landscape / expanded), uk + en (`?lang=en` або кнопка мови на Огляді), стани loading (скелетони) / empty / error (картка з «Повторити»).

- **Огляд**: hero на `var(--g-hero)` з білим балансом місяця, рядком зміни й білою плавною лінією наростаючих витрат; плитки витрат/доходів; топ-5 категорій зі смугами в кольорі категорії; рахунки з балансами; швидкі дії.
- **Операції**: Витрати | Доходи, перемикач місяців, шапка `сума · зміна · +x,x% до N дня <місяця>` з `finance.summary.month`, графік (наростаючі витрати + пунктир минулого місяця / стовпці доходів за джерелами, плавні градієнти), фільтр-чипи категорій, групи днів із сумою дня, FAB «+».
- **Шторка операції**: тип, сума, категорії сіткою, рахунок, дата, нотатка; зміна й видалення (з підтвердженням).
- `tokens.css`: `--c-cat-1..8` (+ світлі варіанти, `--c-cat-4` → `#6cc28a`), тема `[data-app="finance"]`. Документи: DESIGN_SYSTEM.md (рядок про палітру), docs/finance/PLAN.md (рішення 13–14), docs/finance/SCREENS.md («Стан реалізації»). Root `package.json`: `dev:finance`.

**Перевірка.** `biome check` чисто, `typecheck` і `build` проходять, vitest 21/21 (format, chart, aggregate, demo, txForm, route, sqlPersist); `pnpm lint` зелений. Playwright (Chromium) у 390×844 / 844×390 / 1440×900: додати → змінити → reload (запис на місці) → видалити, збереження з миттєвим reload і друга вкладка в режимі «лише перегляд» — усе працює; **помилок консолі немає** (`scripts/screenshots.mjs` завершився з кодом 0, сценарій шторки — «no console errors»).

**Скріншоти** (`artifacts/finance/`):
- Огляд: `home.compact.png`, `home.landscape.png`, `home.expanded.png`, англійською — `home.compact.en.png`, `home.landscape.en.png`, `home.expanded.en.png`
- Операції · Витрати: `operations.compact.png`, `operations.landscape.png`, `operations.expanded.png`, англійською — `operations.{compact,landscape,expanded}.en.png`
- Операції · Доходи: `operations_income.compact.png`, `operations_income.landscape.png`, `operations_income.expanded.png`
- Шторка: `sheet-add.{compact,landscape,expanded}.png`, `sheet-edit.{compact,landscape,expanded}.png`
- Друга вкладка (лише перегляд): `readonly-tab.compact.png`

**Не зроблено / відхилення** (див. `notes.md`): суми — «28 524 ₴» (у uk-UA символ стоїть після числа, у макеті — попереду); Переказ, тег, власна цифрова клавіатура, панель деталей на expanded, пошук — наступні задачі. AGENTS.md (розділ «Команди») поза межами задачі — рядок для нього в `notes.md`.
