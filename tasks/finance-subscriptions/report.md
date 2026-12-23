# Звіт: finance-subscriptions

## Що зроблено

- `modules/finance/src/subs.ts`: `finance.sub.{add,update,list,get,pause,resume,delete,month,due,charge,settle}`; хелпери `occurrence`/`occurrencesBetween`/`nextChargeAfter`, `periodShare` + `scaleMinor` (BigInt, одне округлення), `rateFor`, `reminderAt` (09:00 місцевого). `dates.ts` — `addDays`, `daysBetween`, `addMonthsClamped`; `tx.ts` — `insertSubscriptionExpense` (ті самі перевірки, що й `tx.add`, + `subscription_id` і заданий id); `context.ts` — репозиторій `subs`.
- Списання: витрата з id UUIDv5(`fin:sub:<subId>:<дата>`), ідемпотентно (і для видаленого рядка), потім зсув `next_charge_on`; притискання до кінця місяця й високосні роки покрито тестами; `settle` наздоганяє минулі дати, без курсу — `failed`, а не виняток.
- `apps/finance`: екран **Підписки** `#/subs` (зведення місяць/рік, календар з маркерами й колом «сьогодні», тап по дню фільтрує список, перемикач місяців, рядки з бейджами Сьогодні/Завтра/дата/Прострочено/Пауза, нотатка про нагадування), три layout-и + loading/empty/error; шторка-редактор (усі поля картки, «Записати списання», видалення з підтвердженням); «Найближчі платежі» на Огляді; банер списань при запуску; пункт у рейці/сайдбарі (нижня панель телефону — без змін, 4 пункти).
- На старті — `finance.sub.settle` (окремо від setup, збій не блокує запуск).
- Сповіщення Android: `tauri-plugin-lifeos-notify` підключено в `apps/finance/src-tauri` (Cargo.toml/lock, `lib.rs`, capability з коментарем); `platform/notify.ts` (адаптер + фейк), `shared/reminders.ts`, `shared/useReminderSync.ts` — повна заміна розкладу після старту й кожної мутації.
- Демо: 8 підписок (2 в USD, щотижнева з пропущеними списаннями, річна, на паузі) + фіксовані демо-курси лише в mock.
- i18n uk+en; тести: `modules/finance/src/subs.test.ts` (13), `apps/finance` — `subForm`, `reminders`, `notify`, `route`, `demo`.
- Документи: `docs/finance/SCREENS.md` (навігація, «Стан реалізації (F7)»), `docs/finance/PLAN.md` (рішення 4 оновлено, рішення 18). Рішення й питання — `tasks/finance-subscriptions/notes.md`.

## Відхилення від картки

- `sub.settle` за замовчуванням записує лише минулі дати (`includeToday: true` — і сьогоднішні), щоб бейдж і банер «Сьогодні» мали сенс; сьогоднішнє списання записується наступного дня або кнопкою «Записати списання».
- Після списання 31-го числа в лютому наступні дати йдуть 28-го (немає `anchor_day` у схемі; прогноз у межах місяця — без зсуву). Задокументовано.

## Що не зроблено / ризики

- На пристрої Android нагадування не перевірені (немає пристрою); `cargo clippy -D warnings` для `apps/finance/src-tauri` пройшов, APK не збирався.
- У Tauri немає джерела курсів (F8): підписка в USD на гривневій картці без знімка курсу не спишеться автоматично — потрапить у банер «Не записано».
- Окрема панель деталей на expanded (зараз — бічна шторка редактора), свайп рядка, історія списань у редакторі, налаштування сповіщень (F9).
- `life finance sub …` у CLI з'являється автоматично з реєстру; прапорець `--account <назва>` працює, як і для інших команд, окремого help немає.

## Як перевірити вручну

- `pnpm --filter @study/finance build && pnpm --filter @study/finance preview` → http://localhost:4440/#/subs (чиста IndexedDB — демо засіється з підписками).
- `NODE_PATH=/opt/node-tools/node_modules node apps/finance/e2e/screens.mjs` → `artifacts/finance/subs*.png`, `home*.png` (uk/en, 3 в'юпорти, сценарій день → редактор → збереження; «no console errors»).
- `node scripts/task.mjs verify finance-subscriptions` — PASS; `pnpm lint` — 0; `pnpm test` — 120 файлів / 1240 тестів.

## Питання до оркестратора

- Додати `anchor_day` у `fin_subscription` (окрема задача на `packages/db`)?
- Чи потрібен варіант «без нагадування» (зараз мінімум — у день списання)?
