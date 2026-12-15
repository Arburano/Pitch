# workspace-android — нотатки

## Рішення

- **Ключ Gemini — системне сховище, а не `secrets.json`.** Картка вимагає keychain/keystore і «ніколи у файлах»; ADR 0002 передбачав перехід на `keyring`, коли з'явиться Gemini. Нові залежності Rust: `keyring-core` 1 + сховища під кожну ОС: `android-native-keyring-store` 2 (SharedPreferences, зашифровані ключем Android Keystore; ndk-context ініціалізує tao), `windows-native-keyring-store`, `zbus-secret-service-keyring-store` (чистий Rust, без libdbus), `apple-native-keyring-store`. Ліцензії MIT/Apache-2.0. Не `keyring` 4 (v1-фіча не підтримує Android, а cli тягне зайве). Інтерфейс команд той самий (`secret_get` / `secret_set(key, null)`), але ключі — whitelist (`gemini.key`), помилки — лише категорія без значень, виклики через `spawn_blocking`. Сховище недоступне → ключ живе в пам'яті до закриття (повідомлення в налаштуваннях). rust-version піднято до 1.88 (вимога крейтів сховищ).
- **fs без статичного scope.** Rust (`notes_dir.rs`) дозволяє лише поточну теку нотаток (`allow_directory`, перевірка: абсолютна, існує, не корінь, не домашня). `requireLiteralLeadingDot: false` — інакше `.trash/` і `.*.tmp` атомарного запису модуля нотаток заборонені на Unix; `scopeDroppedPaths: false`. Дозволи fs — лише read-text, write-text, rename, remove, mkdir, exists, read-dir; `readBytes`/`copy`/`sha256` адаптер відхиляє.
- **Обрана тека нотаток** — у `localStorage` (`workspace.notesPath`, не секрет), при старті знову дозволяється; недоступна → типова, вибір лишається.
- **Демо-модель агента і в Tauri** (картка: «ScriptedChatLlm only when no key»): без ключа відповідає демо, пропозиції однаково лише з підтвердженням.
- **Платформа** отримала `secrets`, `notesFolder`, `fetch` (plugin-http, scope лише generativelanguage.googleapis.com), `browserNotifications` (у Tauri `false` — тост замість `Notification`, до W7).
- **dialog-плагін на всіх платформах** (на Android не викликається): платформо-залежна capability ризикує зламати валідацію ACL у tauri-build.
- **gen/android** — копія Finance (лише файли з git): `app.lifeos.workspace`, тема `Theme.lifeos_workspace`, назва Workspace; іконки згенеровано `pnpm tauri icon` (фон адаптивної — `#000000`). Слово `finance` лишилось лише в коментарях `db.rs` (посилання на джерело копії) і в `Cargo.lock` немає.

## Перевірити власнику

- Збірка APK у CI (`workspace-android`): тут немає Android SDK/NDK, Gradle не запускався; Android-гілку `secrets.rs` перевірено лише `cargo check --target aarch64-linux-android` на окремому крейті.
- Android Keystore справді зберігає ключ між запусками (ndk-context від Tauri).
- Windows: Credential Manager, тека `Documents\LifeOS\Notes`, шляхи з `\`, Obsidian на тій самій теці.
- Linux без Secret Service (немає gnome-keyring) — має показати «Системне сховище ключів недоступне».
- Edge-to-edge на телефоні. Пункти — у `БОРГИ.md` (розділи 2 і 3).
