# workspace-android — звіт

Статус: готово, `node scripts/task.mjs verify workspace-android` — PASS, `pnpm lint` — зелений, `cargo test` (4 тести) і `clippy -D warnings` — зелені.

## Зроблено
- `apps/workspace/src-tauri`: крейт `lifeos-workspace` / `lifeos_workspace_lib`, `app.lifeos.workspace`, іконки (зелена галочка), `db.rs` (копія Finance, SAVEPOINT), `notes_dir.rs` (тека нотаток у fs-scope під час роботи), `secrets.rs` (keyring-core + сховище ОС), мінімальні capabilities з поясненням кожного дозволу, `gen/android` з Finance.
- Фронтенд: `platform/tauri.ts` (SQL, тека нотаток, секрети, plugin-http), `platform/tauriFs.ts` (VaultFs для нотаток), `index.ts` обирає Tauri/mock; `data.tsx` — ключ із системного сховища, демо-LLM без ключа, зміна теки нотаток; налаштування — збереження ключа на пристрої й тека нотаток (ПК); `Notification` вимкнено в Tauri; рядки uk/en.
- Тести: `tauri.test.ts`, `tauriFs.test.ts`, ключ у `agentHost.test.ts`.
- CI: джоба `workspace-android` (артефакт `workspace-android-apk`). Документи: рішення 10 у `docs/workspace/PLAN.md`, команди в `AGENTS.md`, перевірки в `БОРГИ.md`. Деталі — `notes.md`.

## Не перевірено тут
APK/Gradle, Android Keystore, Windows — див. «Перевірити власнику» в `notes.md`.
