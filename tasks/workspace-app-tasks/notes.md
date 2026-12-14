# workspace-app-tasks — нотатки

## Рішення

- **Платформа скопійована з Finance** (`apps/workspace/src/platform/{index,mock,sqlPersist}.ts` + тест): sql.js, копія в IndexedDB `lifeos-workspace` → `workspace.sqlite`, збереження через 150 мс і `flush` на `pagehide` / `beforeunload` / `visibilitychange`, Web Lock `lifeos-workspace-writer` (друга вкладка — лише перегляд, банер, `ReadOnlyError`). Tauri-адаптера немає (W6), `getPlatform()` завжди повертає mock. Причина: додатки не імпортують один одного. **Follow-up:** `sqlPersist.ts`, `mock.ts` (з параметрами імені бази/замка), `useCommand`/`Provider` з `data.tsx` і `i18n/index.tsx` майже однакові у Finance і Workspace — кандидати в `packages/*` (окрема задача).
- **Демо** (`shared/demo.ts`): 7 проєктів (4 активні з карти, 2 на паузі, 1 завершений) і ~40 задач відносно «сьогодні», лише через `ws.project.add` / `ws.task.add` / `ws.task.complete`. Виконані в минулі дні закриваються з підміненим `ctx.now` (`completedAt` у минулому), щоб Огляд і серія мали історію. Увесь сід — одна `sql.transaction` з маркером `local_meta.workspace_demo_seeded`; базу без маркера, але з проєктами, не засіваємо.
- **Власна оболонка `app/Shell.tsx` замість `AppShell`** з `@study/ui`: макет вимагає акцентну «пігулку» активної вкладки, бренд-знак, список активних проєктів у рейці й смугу агента праворуч — `AppShell` цього не вміє, а змінювати `packages/ui` поза межами задачі. Екрани все одно збираються з `ScreenShell` (header/primary/tertiary).
- **Задача**: на ПК в екрані проєкту — панель у `tertiary` (`TaskEditor variant="panel"`), в інших місцях і режимах — `Sheet`. Збереження — `savePlan()` (`shared/taskForm.ts`, з тестами): reopen → `ws.task.update` (лише змінені поля) → `ws.task.move` (проєкт) → `ws.task.complete`. Зняти дату = зняти час і повтор (модуль не дозволяє повтор без дати).
- **Швидке додавання**: живий розбір `ws.task.parse` на кожен символ (з `keepPrevious`, підсвічування лише тих токенів, що досі збігаються з текстом), створення — `ws.task.quick` (з `projectId` екрана проєкту як запасним). Підсвічування — прозоре `textarea` поверх «дзеркала» з `<mark>`. Швидкі дати переписують фразу (`shared/quickText.ts`, з тестами): «Цього тижня» = «цієї неділі».
- ~~Тема в `index.css`~~ — після рев'ю перенесена в `packages/ui/src/styles/tokens.css` (`[data-app="workspace"]`), в `index.css` лише утиліти на токенах. Початковий запис: **Тема поверхонь Workspace у `apps/workspace/src/index.css`** (ті самі значення, що `[data-app="finance"]` у `tokens.css`; там же `--g-hero-ws`, шкала `--t-ws-*`, `--r-ws-card/hero` і утиліти `pk-1..4`, `dot-*`, `bg-brief`, `bg-bar-done`). Причина: `tokens.css` для `data-app="workspace"` задає лише акцент і hero, а `packages/ui` поза scope. **Follow-up:** перенести блок у `packages/ui/src/styles/tokens.css`. У компонентах — лише класи на цих токенах (жодних hex/px/box-shadow; контури — `outline`).
- **Кнопки** — `ActionButton` у `shared/ui.tsx` замість `Button` з класами-перевизначеннями: `cn` у `@study/ui` не зливає конфліктні Tailwind-класи, тож `bg-accent` поверх `bg-surface-high` не працював надійно.
- **Огляд**: «Фокус по проєктах» — кількість виконаних задач (модуль не рахує години). Графік — виконані із запланованих (`plannedDone` / `planned`) по днях, з `sr-only`-таблицею.
- Root `package.json`: скрипт `dev:workspace`. Скріншоти/сценарій — `apps/workspace/e2e/screens.mjs` (не частина vitest).
- Кореневий `vitest.config.ts`: оркестратор додав `apps/finance` і `apps/workspace` — `pnpm test` тепер запускає й тести застосунку.
- **Повернення фокуса після шторки** — у `App.tsx` (`returnFocus`): `Sheet` з `@study/ui` відкривається без `Drawer.Trigger`, і vaul після закриття лишав фокус на `body`. Follow-up: опція `returnFocus` / `onCloseAutoFocus` у самому `Sheet`.
- **Своє нагадування** валідує `customReminder()` (`shared/reminderInput.ts`): ціле > 0, ≤ 30 днів, без обрізання.

## Перевірити власнику

- Справжній пристрій (Android / Windows) і Tauri — W6; тут лише Chromium (Playwright) у 390×844, 844×390, 1440×900.
- Нагадування лише зберігаються; сповіщення не надходять (W6).
- Вибір дати й часу — системні `<input type="date|time">` через `showPicker()`; вигляд пікера залежить від браузера/ОС.
- Відхилення від макета: «Швидке додавання» на ПК — бічна шторка, а не діалог 480px по центру; Задача в landscape — одна колонка (шторка 360px), «Фокус» — у задачах, а не годинах; брифінг, «З інших додатків», «Що далі», «Зберегти як нотатку», «План тижня», «Новий проєкт» — заглушки/неактивні до агента. Подивитись `artifacts/workspace/*.png` і підтвердити.
- Коли сьогодні понеділок, тиждень у демо майже порожній (історія виконаних — у минулому тижні): це чесні дані, а не баг.
