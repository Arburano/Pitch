# workspace-notify — звіт

**Статус:** зроблено; `node scripts/task.mjs verify workspace-notify` — PASS (0 файлів поза scope), `pnpm lint` — зелений. Kotlin не компілювався (немає Android SDK) — його перевірить CI `workspace-android`.

## Що зроблено

- **`plugins/lifeos-notify`** (новий Tauri-плагін, за зразком `share-target`): Rust — `lib.rs`/`desktop.rs`/`mobile.rs` (ПК: `status` → `supported: false`, `drain` → порожньо, решта — `UNSUPPORTED`; тести serde і desktop), `build.rs` з 13 командами, `permissions/default.toml` + автогенеровані. Kotlin (`android/src/main/java`): `NotifyPlugin` (команди, дозвіл POST_NOTIFICATIONS через механізм Tauri, тапи → рядок `open`, подія `action`), `NotifyReceiver` (дії шторки, будильники, `BOOT_COMPLETED`/`MY_PACKAGE_REPLACED`/зміна точних будильників; `exported=false`), `Notifier` (6 каналів, таймер з системним хронометром, кінець помодоро, InboxStyle «Сьогодні», MessagingStyle агента з RemoteInput, швидкий запис з трьома RemoteInput, нагадування з «Виконано»/«Відкласти 10 хв», AlarmManager exact/window), `NotifyStore` (атомарна черга `queue.jsonl` і `state.json` під замком, підписи, `Clock`). Маніфест: POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, RECEIVE_BOOT_COMPLETED (без FOREGROUND_SERVICE — пояснення в коментарі й notes).
- **`apps/workspace/src-tauri`:** залежність на плагін, `.plugin(tauri_plugin_lifeos_notify::init())`, capability `lifeos-notify:default` з поясненням кожної команди.
- **JS:** `platform/notify.ts` (`NotifyHost`, Tauri-адаптер, фейк для демо й тестів), `platform/{index,tauri,mock}.ts` (`notify`); `shared/notifyQueue.ts` (розбір черги, план, id застосованих, `applyAction`), `shared/notifyPayload.ts` (таймер + двійник математики хронометра, «Сьогодні», нагадування на 14 днів, розмова агента, підписи), `shared/notifyPrefs.ts`, `shared/notifyEvents.ts`; `features/notify/NotifyBridge.tsx` (шле стан у плагін і застосовує чергу при запуску / поверненні / сигналі); `features/agent/NotifySection.tsx` у Налаштуваннях (дозвіл, «Сьогодні», швидкий запис, приховування на локскріні, точні будильники); `shared/data.tsx` — `mutateAt` (дії зі шторки з часом натиску); `AgentProvider` — подія відповіді агента; i18n uk/en.
- **Тести:** `notifyQueue.test.ts`, `notifyPayload.test.ts`, `notifyPrefs.test.ts`, `platform/notify.test.ts` (усього в застосунку 117 тестів, зелені); Rust — 4 тести плагіна.
- **Документи:** PLAN.md — рішення 11; SCREENS.md — розділ «19. Сповіщення (Android, W7)»; БОРГИ.md — розгорнутий чекліст для телефону (замість «Сповіщень поки немає»).

## Перевірки

- `pnpm exec biome check apps/workspace`, typecheck, build, `vitest run` (117), `cargo check`/`clippy -D warnings` застосунку й плагіна — усе в `check` картки, PASS.
- `cargo check --target aarch64-linux-android` для плагіна — OK.
- Браузер (preview 4450, Playwright, compact і expanded): Налаштування → «Сповіщення» рендеряться, «Дозволити» й перемикачі працюють з фейком, помилок консолі немає.

## Відхилення від картки

- Каналів 6 (додано «Кінець помодоро»): тихий «Таймер» і гучне сповіщення про кінець не можуть бути в одному каналі.
- CI і `pnpm-lock.yaml` не змінювались — не було потреби.

## Перевірити власнику

Див. `tasks/workspace-notify/notes.md` і `БОРГИ.md` (розділ 3, «Workspace: шторка сповіщень (W7)»): збірка Kotlin у CI, кожен тип сповіщення, відповідь зі шторки з убитим процесом, нагадування після перезавантаження, Doze, приватність на локскріні.
