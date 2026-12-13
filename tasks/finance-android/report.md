# finance-android — звіт

## Зроблено

- `apps/finance/src-tauri`: крейт `lifeos-finance` / `lifeos_finance_lib`, `app.lifeos.finance`, productName Finance; `src/db.rs` (копія з `apps/app`, `db_batch` через SAVEPOINT + тест вкладеного пакета), `src/lib.rs` (лише `db_execute`, `db_batch`, база `<app data>/finance.sqlite`), `capabilities/default.json` (лише `core:default`), CSP без зовнішніх хостів, власні іконки (`icons/app-icon.svg` → `pnpm tauri icon`), `Cargo.lock`.
- `gen/android` скопійовано з Archive (лише файли з git): `app.lifeos.finance`, edge-to-edge `MainActivity`, без SEND-фільтрів, підпис release з `keystore.properties`, `.gitignore` для build/.kotlin; адаптивна іконка. Слова `archive` у копії немає.
- Фронтенд: `src/platform/tauri.ts` (`invoke('db_execute'|'db_batch')`, `transaction()` = BEGIN IMMEDIATE … COMMIT з відкатом залишеної після reload транзакції, `readOnly: false`), `platform/index.ts` обирає адаптер через `isTauri()` динамічним імпортом; тест `src/platform/tauri.test.ts`. У Tauri `mock: false` — `data.tsx` уже не сіє демо (лише `finance.setup` в одній транзакції) і не блокує вкладки, змін там не треба.
- `package.json`: `@tauri-apps/api`, dev `@tauri-apps/cli` (версії як в Archive), скрипт `tauri`; `pnpm-lock.yaml`.
- CI: джоба `finance-android` (як `archive-android`, артефакт `finance-android-apk`). Десктоп-матриця не узагальнена (збирає й публікує лише Study з кореня) — Finance не додано.
- Документи: рішення 15 у `docs/finance/PLAN.md`, команди в `AGENTS.md`, перевірка на телефоні в `БОРГИ.md`. Рішення й неперевірене — `notes.md`.

## Перевірки

- `check` картки — зелений (biome, typecheck, build, vitest 8 файлів / 24 тести, cargo check, clippy -D warnings); додатково `cargo test` (1 тест) і `pnpm lint`.
- Системні бібліотеки webkit2gtk-4.1 вже були, нічого не встановлювалось.
- Gradle / Android-збірка тут не запускалась (немає SDK) — перевірить CI.

## Зауваження

- `node scripts/task.mjs verify` без змінних вважає `БОРГИ.md` поза scope: git виводить кириличний шлях з екрануванням (`core.quotePath`). Пройшло з `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.quotePath GIT_CONFIG_VALUE_0=false`. Варто виправити в `scripts/task.mjs` (`git -c core.quotePath=false` або `-z`).
