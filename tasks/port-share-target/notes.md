# Нотатки: port-share-target

## Рішення

- Плагін за схемою офіційних плагінів Tauri v2 (звірено з `tauri-plugin-dialog` 2.9.0 і `tauri-plugin-opener` 2.7.3 у `~/.cargo/registry`): крейт `tauri-plugin-share-target`, `links`, `build.rs` з `android_path("android")`, Kotlin `app.tauri.sharetarget.ShareTargetPlugin`.
- Rust-команди `take` / `finish` є лише на ПК (`#[cfg(desktop)]`); на Android виклик не обробляється в Rust і йде в Kotlin (tauri 2.13 `webview/mod.rs`, ім'я команди в lowerCamelCase). `register_listener` / `remove_listener` у Rust не визначено — їх обробляє базовий `Plugin` у Kotlin.
- Результат `take` збирається вручну з `JSObject` / `JSArray`; `null` кладеться як `JSONObject.NULL`, бо `JSONObject.put(key, null)` видаляє ключ. Форма звірена тестом Rust із `docs/port/fixtures/share-target.json`.
- **Додатково до картки: хук `onResume(activity)`.** Tauri викликає `load()` плагіна один раз на процес (`PluginHandle.loaded`). Якщо після `finish()` (холодний Share) процес живий, наступний Share створює нову activity — `onNewIntent` не приходить, `load()` не повторюється, і шару було б втрачено. Тому `onResume` теж перевіряє `activity.intent`; щоб intent не потрапив у чергу двічі, плагін пам'ятає останній прийнятий (`seenIntent`, порівняння за посиланням). Активність для `finish` — остання з `onResume` (слабке посилання), інакше та, з якою створено плагін.
- Прибирання кешу (після рев'ю): перед копіюванням видаляються лише теки `cache/shared/<epoch-ms>`, старші за 24 год; свіжі, нечислові й поточна не чіпаються. Прибирання і створення нової теки — під одним блокуванням (`@Synchronized` у `ShareIntents`); ім'я теки унікальне навіть для двох `take` в одну мілісекунду. Команди `release` поки немає.
- Потоки: `load` / `onNewIntent` / `onResume` — головний потік, `@Command` — потік IPC (JNI, `PluginManager.runCommand`). Тому `pendingIntent` / `seenIntent` / `createdForShare` — лише під `synchronized(lock)`, `take` забирає й очищає pending атомарно (Share посеред `take` не губиться), `finish()` / `moveTaskToBack` і відповіді `take` — через `runOnUiThread`; якщо activity вже завершується — блок виконується в поточному потоці, щоб JS отримав відповідь.
- Логи — лише кількість пропущених файлів і клас винятку, без тексту й імен файлів.

## Перевірити власнику

- Kotlin не компілювався: на машині виконавця немає Android SDK. Перед першою збіркою APK (CI або локально): `pnpm --filter @study/archive tauri android android-studio-script` → у `GeneratedPlugins.kt` є `app.tauri.sharetarget.ShareTargetPlugin`; `./gradlew :share-target:compileDebugKotlin` і `:app:compileUniversalDebugKotlin` без помилок.
- На телефоні: «Save to Archive» є в шторці Share для тексту, посилання, фото, кількох фото, PDF.
- Холодний старт від Share (Archive закритий) → форма з даними → після збереження повернення в додаток-джерело, activity закрита.
- Archive відкритий → Share з іншого додатка → форма відкривається (подія `share-received`) → після збереження Archive йде у фон.
- Холодний Share → зберегти → одразу ще один Share: друга шара теж відкривається (перевірка хука `onResume`).
- Файли з Share зберігаються в `media/` запису (fs-scope `<cache>/shared`; перевірити, що шлях кешу Kotlin `/data/user/0/…/cache` збігається з `app_cache_dir` Rust).
- Після вбивства процесу системою й відновлення з «Недавніх» та сама шара може відкритися повторно (як у Flutter-версії) — дубль посилання ловить vault.
