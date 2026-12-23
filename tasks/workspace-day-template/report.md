# Звіт: workspace-day-template

## Що зроблено

- **Міграція 0010** (`packages/db/migrations/0010_dizzy_speed_demon.sql`, `migrations.gen.ts`): `ws_task.estimate_min` / `plan_date` / `plan_time`, нові таблиці `ws_day_template` і `ws_day_plan` (індекс `local_date`), обидві `lww` у `SYNCED_TABLES`. Тест таблиць — у `packages/db/src/workspace.test.ts`. ARCHITECTURE §4 оновлено.
- **`modules/workspace/src/dayTemplate.ts`**: zod-формат блоків, тихих годин і правил підказок, перевірка блоків (перетини окремо для кожного дня тижня, через північ — лише `sleep`), типові «Будні» / «Вихідні» за відповідями власника (підйом 08:00, ранковий план 08:10, спортзал пн/ср/пт через `days` блоку, сб–нд без роботи, навчання у `free`-блоках, `cooldownMin: 20`, `maxPerDay: null`).
- **`planner.ts`**: чиста детермінована `planDay` (закріплені → кандидати → бал → жадібне заповнення `focus` / `work` / `free` / `commute≤15` від «зараз», буфер 5 хв, поділ на сесії ≥ 25 хв, `overflow` з причинами `no_capacity` / `blocked_project` / `too_long`, `reasons` і `score` для кожного пункту, `conflicts` закріплених, моменти підказок, `morningAt`, блок Sport через `sportDay`). Є також `planSummaryText` (uk/en). 27 тестів: порядок і бали, пропуск, підзадачі, план на інший день, `carried`, майбутній день, повтори, оцінка за замовчуванням, минуле, `projectIds`, commute, місткість, поділ, закріплення й перетини, DST весна/осінь у Києві, Нью-Йорк проти Києва, тихі години, підказки (пауза, ліміт, минуле), Sport, правки дня, без шаблону, детермінованість.
- **`day.ts`** — команди `ws.day.setup`, `ws.day.template.list|get|set|delete`, `ws.day.template.block.add|update|delete`, `ws.day.plan`, `ws.day.accept`, `ws.day.blocks.set`, `ws.day.move` (`tomorrow` | дата | `earlier` | `later`, + `time`), `ws.day.skip|unskip`, `ws.day.pin` (`time` | `"now"`), `ws.day.summary`. Мутації від агента — пропозиції. Тести (`day.test.ts`, 15) покривають і це.
- `ws.task.add` / `update` приймають `estimateMin`, `planDate`, `planTime` (час без дати → `invalid`; нова дата скидає час). Наступний екземпляр повтору бере оцінку, але не план.
- Дзеркало `Задачі.md`: ⏳ тепер записується в `plan_date` (при імпорті й для нових рядків); прибрано попередження «not stored yet». Тест — у `mirror.test.ts`.
- Документація: розділ «Реалізація W8d» наприкінці `docs/workspace/PROACTIVE.md` і правка рядка про ⏳ у W8c; рішення й пункти для власника — у `tasks/workspace-day-template/notes.md`.

## Відхилення від картки

- `ws.day.plan` має `mutates: false`: агент читає план без пропозиції, а знімок `items_json` пишеться лише для користувача й лише коли розрахунок змінився (notes, рішення 4).
- Додав `ws.day.setup`, `ws.day.accept`, `ws.day.blocks.set`, `ws.day.unskip` (вони є в таблиці «Команди» PROACTIVE), а також необов'язкове поле `days` у блоці й хук `WorkspaceCtx.sportDay`.
- `nudge_json` і правила підказок — за відповідями власника, а не за початковим рішенням 1 (notes, рішення 2 і 6).

## Що не зроблено / ризики

- `modules/agent` `DEFAULT_POLICY` (поза scope) не забороняє агенту `ws.day.setup` / `accept` / `summary`. За PROACTIVE агенту вони не потрібні, але зараз він може їх лише запропонувати (самі вони не виконаються). Варто додати їх у `deny`.
- `pnpm lint` падає на чужих незакомічених файлах (`apps/workspace/src/platform/tauri.ts`, `shared/data.tsx`, `docs/sport/PLAN.md`: форматування). `pnpm typecheck` — 0. `pnpm test`: 1635/1637; 2 падіння в `apps/workspace/src/platform/tauri.test.ts` (у mock немає `tauriModifiedAt`) — це паралельна картка workspace-tasks-md-app, не ця.
- Поки поточний час іде всередині блоку з задачами, знімок плану переписується раз на 5 хв (один рядок outbox).

## Як перевірити вручну

`(cd modules/workspace && pnpm vitest run)` — 289 тестів; `(cd packages/db && pnpm vitest run)` — 44. Через Registry: `ws.task.add {title, dueDate: <сьогодні>}` → `ws.day.plan` → задача о 09:00 у «Робота»; `ws.day.move {taskId, to: "tomorrow"}` → сьогодні її немає, `ws.day.plan {date: <завтра>}` — є, термін не змінився.

## Питання до оркестратора

- Додати `ws.day.setup`, `ws.day.accept`, `ws.day.summary` у `deny` політики агента (окрема дрібна правка в `modules/agent`)?
- Що потрібно для UI-картки W8e: `ws.day.plan` повертає `DayPlanResult`, тобто `blocks[]` (`startAt` / `endAt`, `source`), `items[]` (`start` / `end`, `pinned`, `part`, `conflicts`, `reasons`), `overflow[]` з `reason`, `done[]`, `skipped[]`, `capacityMin` / `plannedMin` / `freeMin`, `status`, `summary`, `customBlocks`. Для меню задачі — `ws.day.move` (`dueToday` для позначки «термін сьогодні»), `skip` і `pin`. Для екранів «Шаблон дня» / «Блок» — `ws.day.template.*` і `block.*`; помилку `template_overlap` треба показати текстом. На кожну мутацію UI має перераховувати `ws.day.plan`. Коди `reasons` / `overflow.reason` потребують ключів i18n у застосунку.
