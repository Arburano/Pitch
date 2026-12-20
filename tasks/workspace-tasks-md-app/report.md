# Звіт: workspace-tasks-md-app (W8c2)

## Зроблено

- **Під'єднання дзеркала** (`apps/workspace/src/shared/data.tsx`, `shared/mirrorSync.ts`): `workspaceMirrorCommands` з `MirrorCtx` (сховище нотаток, `ensureFolder` → `notes.folder.ensure`); одна серіалізована черга `MirrorSync`; експорт з дебаунсом 2 с після кожної мутуючої `ws.*` (UI, дії зі шторки через `invokeAt`, застосовані пропозиції агента, «Редагувати й застосувати»); старт / повернення в застосунок / опитування кожні 30 с — імпорт змінених файлів (час зміни через `stat`) і експорт; правка `Задачі.md` у редакторі — одразу синхронізація; після запису — `notes.refresh`.
- **Захист резервної копії**: файл без стану дзеркала на цьому пристрої з задачами, невідомими базі, не чіпається (модуль на порожній базі стер би ці рядки) → тост «… · Відновити».
- **«Відновити задачі з файлів»** (`shared/mirrorRestore.ts`) — справжнє відновлення (проєкти за текою або нові, задачі з невідомих рядків, вкладеність, потім `ws.mirror.import`); `ws.mirror.rebuild` — окрема кнопка «Перезаписати файли з застосунку» з попередженням. Картка прирівнювала їх — див. notes.md.
- **UI**: Налаштування → «Задачі як markdown» (`features/agent/MirrorSection.tsx`: перемикач на пристрій, типово увімкнено; тека; остання синхронізація; «Експортувати зараз»; відновлення й перезапис з підтвердженням; останні конфлікти). Тости (`features/mirror/MirrorBridge.tsx`): оновлено / конфлікт / знайдено невідомі задачі / помилка. i18n uk + en.
- **Android, тека LifeOS**: SAF (`ACTION_OPEN_DOCUMENT_TREE` + постійний дозвіл), новий плагін `plugins/lifeos-files` (Rust + Kotlin `FilesPlugin`; на ПК — unsupported), адаптер `platform/safFs.ts` (`VaultFs` без змін, віртуальний корінь `/LifeOS/Notes`), `createSharedFolder` у `platform/tauri.ts`; одноразове копіювання нотаток із приватної теки з перевіркою, стара копія до «Видалити стару копію» (`platform/notesMigrate.ts`); шторка першого запуску й розділ «Тека LifeOS» (`features/agent/SharedFolderSection.tsx`). Capability: `lifeos-files:default`, `fs:allow-stat` з поясненнями.
- **`modules/notes`**: `notes.search` пропускає файли з `lifeos: tasks`; нова немутуюча `notes.refresh {paths}`; README.
- **Тести**: `shared/mirror.test.ts` (дебаунс, вимкнено, імпорт, конфлікт, захист + відновлення після «перевстановлення», хелпери), `platform/sharedFolder.test.ts` (SAF-адаптер, перенесення / прибирання, вибір / втрачений дозвіл), 2 тести в `modules/notes`.
- **Документи**: PLAN.md рішення 15–16, SCREENS.md §26 «Стан реалізації (W8c2)», БОРГИ.md (перевірки на телефоні й ПК), `tasks/workspace-tasks-md-app/notes.md` (Рішення / Перевірити власнику).
- **Скріншоти** (`ONLY=mirror node apps/workspace/e2e/screens.mjs`): `artifacts/workspace/mirror-settings.{compact,landscape,expanded}.png`, `mirror-conflict.{…}.png`, `mirror-rebuild-confirm.compact.png`, `mirror-conflicts-list.compact.png`; сценарій — вимкнути дзеркало → виконати задачу → у файлі `[/]` → увімкнути → тост конфлікту, новіша зміна з файлу. Повний прогін e2e — без FAIL і помилок консолі.

## Не зроблено / обмеження

- Kotlin не компілювався (немає Android SDK) — перевіряє CI.
- Конфлікти не пишуться в «Журнал» проєкту (там лише записи часу) — тост + список у налаштуваннях.
- Відновлення живе в застосунку; варто перенести в модуль як `ws.mirror.restore` (для CLI).
- CLI `life ws mirror …` не під'єднано (поза scope).

## Перевірки

- `check` картки: biome (137 файлів, чисто), `modules/notes` vitest 74/74, `@study/workspace` typecheck + build, `apps/workspace` vitest 140/140 (24 файли), `cargo clippy -D warnings` — усе зелене (check exit 0).
- `node scripts/task.mjs verify workspace-tasks-md-app` → FAIL лише через «out of scope»: diff рахується від бази картки й захоплює вже закомічені зміни паралельних задач (Sport S10 `941861e`, workspace-day-template: `modules/workspace`, `packages/db`, `pnpm-lock.yaml`, `AGENTS.md`, CI). Незакомічені зміни в робочому дереві — лише в `scope.write` цієї картки.
- `pnpm lint` — 0; `pnpm test` — 159 файлів, 1669 тестів, 0 падінь.
- Playwright: повний `node apps/workspace/e2e/screens.mjs` — без FAIL і помилок консолі; preview на 4451 зупинено.
