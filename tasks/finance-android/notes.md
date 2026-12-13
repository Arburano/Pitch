# finance-android — нотатки

## Рішення

- **`db_batch` — SAVEPOINT, а не BEGIN** (відмінність від `apps/app/src-tauri/src/db.rs`). У Tauri `transaction()` платформи — це `BEGIN IMMEDIATE … COMMIT` через `db_execute`; репозиторії `@study/db` пишуть пакетами (`db_batch`), і `conn.transaction()` всередині вже відкритої транзакції падав би. SAVEPOINT поза транзакцією поводиться як BEGIN, усередині — відкочує лише свій пакет. Тест у `db.rs` це покриває. Причина не тягнути спільний крейт — рішення 8 у `docs/finance/PLAN.md`.
- **Відкат «завислої» транзакції.** З'єднання SQLite живе в Rust, а WebView може перезавантажитись посеред `finance.setup`. Якщо `BEGIN IMMEDIATE` каже «within a transaction», `platform/tauri.ts` робить `ROLLBACK` і починає знову (тест `tauri.test.ts`). `transaction()` викликається лише на старті, до показу екранів, тож чужі запити між командами не вклинюються; якщо згодом транзакції знадобляться під час роботи — потрібна окрема Rust-команда або черга в адаптері.
- **Нова залежність фронтенду** `@tauri-apps/api` (+ dev `@tauri-apps/cli`) — ті самі версії, що в `apps/archive`; лише `invoke` і `isTauri`. Адаптер обирається динамічним імпортом, тож sql.js не вантажиться в Tauri.
- **Capabilities** — лише `core:default`; плагінів немає (власні команди застосунку дозволу не потребують). CSP без зовнішніх хостів.
- **`gen/android`** скопійовано з Archive (лише файли з git): `app.lifeos.finance` (namespace, applicationId, теки Kotlin у `app/` і `buildSrc/`), тема `Theme.lifeos_finance`, рядки без `share_target_label`, у маніфесті немає SEND/SEND_MULTIPLE. Лишились шаблонні речі Tauri: дозвіл INTERNET (потрібен `tauri android dev` і згодом ринку), FileProvider і `file_paths.xml`, leanback, `activity_main.xml`. Слова `archive` у копії не лишилось.
- **Іконки** — `src-tauri/icons/app-icon.svg` (графік з `public/favicon.svg`, cyan на чорному) → `pnpm tauri icon`; Android-мипмапи перенесено в `gen/android/app/src/main/res` разом з адаптивною іконкою (`mipmap-anydpi-v26`, фон `#000000`), теки `icons/android` та `icons/ios` прибрано.
- **CI**: джоба `finance-android` за зразком `archive-android`. Десктоп-матриця не узагальнена (збирає `apps/app` з кореня і публікує реліз Study) — Finance туди не додано.

## Перевірити власнику

- APK з артефакту `finance-android-apk`: установка, додати операцію → вбити процес → відкрити — дані на місці (рядок у `БОРГИ.md`, розділ 3).
- Edge-to-edge і безпечні зони на телефоні (вертикально / горизонтально).
- Що `pnpm tauri android build` у CI справді проходить з закоміченим `gen/android` (тут немає Android SDK; Gradle не запускався).
- `pnpm --filter @study/finance tauri dev` на Windows: база у `%APPDATA%\app.lifeos.finance\finance.sqlite`, дані переживають перезапуск.
