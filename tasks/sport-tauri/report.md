# Звіт: sport-tauri

## Що зроблено

- **`apps/sport/src-tauri`** — crate `lifeos-sport`, `app.lifeos.sport`, productName Sport; іконки з `icons/app-icon.svg` (піксельна гантель з favicon, `#ff9a3c` на чорному) через `pnpm tauri icon`. SQLite `<app data>/sport.sqlite`: `db.rs` скопійовано з Finance (`db_execute`/`db_batch`, SAVEPOINT, Rust-тест). `files.rs` — `export_save` (діалог «Зберегти як» + plugin-fs) для шаблону `.md` / плану `.json`. Capabilities мінімальні й прокоментовані: `core:default` + 6 поштучних дозволів `lifeos-notify`, мережі немає.
- **`platform/tauri.ts`** з `transaction()` (BEGIN IMMEDIATE, відкат завислої транзакції), `platform/index.ts` вибирає Tauri/mock через `isTauri()`; на пристрої демо не засівається (`mock: false`), лише `sport.setup` і міграції `packages/db`. Хост без нативу винесено в `platform/browser.ts` (запасний для ПК). `shared/files.ts`: `saveText` через платформу (браузер — завантаження, Tauri — діалог).
- **Сповіщення (`platform/notify.ts`, команда `timer` плагіна):** «Тренування триває» з секундоміром; відпочинок — відлік з точним будильником на кінець (сигнал з вимкненим екраном); пропуск/«Далі»/новий підхід — назад до секундоміра, будильник знято; завершення/скасування — сповіщення прибрано. «Стоп» у шторці на відпочинку = пропустити, дотик = відкрити сесію (черга `drain`/`ack` при поверненні). Дозвіл — на першому тренуванні. Підписи — з i18n (`notify.*`). Тести на чисту логіку й адаптер з фейковим плагіном.
- **`gen/android`** — копія Finance з перейменуванням (`app.lifeos.sport`, `Theme.lifeos_sport`, `MainActivity` з `enableEdgeToEdge()`), мипмапи з нової іконки, фон іконки чорний; у маніфесті — `USE_EXACT_ALARM` з поясненням.
- **CI:** джоб `sport-android` у `.github/workflows/ci.yml` за зразком finance/workspace, з кроком «Stable signing key», артефакт `sport-android-apk`.
- **Модуль:** `sport.plan.create` (порожня чернетка, типово 1 день), `sport.plan.day.add` (до 7, ключ `day-N`), `sport.plan.day.delete` (мʼяко з вправами; останній день і день активного тренування — ні); `daysPerWeek` стежить за кількістю днів. У застосунку: «Створити порожній» на «Новий план» → перший день; «+ Додати день» під днями; «Видалити день» (з підтвердженням) у шторці дня; порожній день не показує «≈ 5 хв».
- **`logic/nameMatch`:** схожість × покриття слів руху, буст «той самий рух + те саме обладнання», `flyes→fly`, `smith`=machine, злиті слова. «DB Lateral Raises» → Side Lateral Raise / Махи гантелями в сторони (auto), «Smith Machine Shrug(s)» → шраг, без присідань у кандидатах. Тести додано.
- **e2e:** годинник закріплено `context.clock.install` (пн 2026-12-14 10:00, Europe/Kyiv, `SPORT_NOW`), новий сценарій `plan-empty`. Прогін `ONLY=train,plan-new,session,plan-empty,plan-edit` у 3 в'юпортах — без помилок консолі.
- Документи: `docs/sport/PLAN.md` (архітектура на пристрої, шторка, S10-команди, рішення 11, таблиця команд), `docs/sport/SCREENS.md` (порожній план, збереження .md, розділ S10), `AGENTS.md` (tauri dev / android build / clippy Sport, SPORT_NOW, plan-empty). Рішення й перевірки для власника — `tasks/sport-tauri/notes.md`.

## Відхилення від картки

- «Workout-in-progress» і відпочинок ділять один слот `timer` плагіна (у плагіна одне постійне сповіщення на застосунок) — окремих двох сповіщень немає.
- Звук/вібрацію на окреме сповіщення не налаштувати (канал Android); якщо в Налаштуваннях вимкнено обидва — будильника немає, лише секундомір.
- Додано `tauri-plugin-dialog`/`tauri-plugin-fs` (для збереження шаблону на Android) — картка цього прямо не просила, але без них «Завантажити .md» в APK не працює.

## Що не зроблено / ризики

- Android-збірку тут не запускав (немає SDK) — лише `cargo clippy`/`cargo test` для desktop; збере CI.
- Бажані зміни плагіна `lifeos-notify` (не чіпав): (1) `setAlarmClock` або опція для таймерів — у глибокому Doze `setExactAndAllowWhileIdle` може обмежуватися частотою; (2) опція набору дій сповіщення таймера (для Sport «Пауза» зайва, «Стоп» краще підписати «Пропустити»); (3) окремі підписи для режимів «відпочинок»/«секундомір» замість спільних `timerPomodoro`/`timerStopwatch`.
- Якщо застосунок вбито, а користувач натиснув «Стоп» на відпочинку, при наступному відкритті відпочинок у сесії відновиться з `localStorage` (рядок черги вже підтверджено) — дрібниця.
- `pnpm lint` падає не через Sport: `apps/workspace/e2e/screens.mjs` (формат, паралельна задача) і попередження в `packages/ui/src/styles/tokens.css`. `docs/sport/PLAN.md` мав формат-помилку ще в HEAD — виправлено.

## Як перевірити вручну

- Перевірка картки: `biome check apps/sport modules/sport`, typecheck модуля й застосунку, `vitest` модуля (170) і застосунку (51), `build`, `cargo clippy -D warnings` — усе зелене. `cargo test` src-tauri — 3/3. `pnpm test` — 1669/1669, `pnpm typecheck` — OK.
- `pnpm --filter @study/sport build && pnpm --filter @study/sport preview`, потім `NODE_PATH=/opt/node-tools/node_modules ONLY=session,plan-empty node apps/sport/e2e/screens.mjs`.
- На пристрої — список у `tasks/sport-tauri/notes.md` («Перевірити власнику»).

## Питання до оркестратора

- Перенести «Перевірити власнику» з `notes.md` у `БОРГИ.md`.
- Чи робити зміни плагіна `lifeos-notify` з розділу ризиків окремою карткою?
