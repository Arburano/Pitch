# share-target — Share з інших додатків (F1)

Джерело: `app/android/app/src/main/kotlin/com/arburano/share_archive/{ShareIntents,MainActivity}.kt`, `app/android/app/src/main/AndroidManifest.xml`, `app/lib/platform/{share_api.g.dart,share_bridge.dart}` (Pigeon-визначення — `app/pigeons/share_api.dart`); рядки підключення — `app/lib/app.dart`, `app/lib/features/capture/share_screen.dart`. Ціль: `plugins/share-target` + адаптер `platform/*` (MAP F1 `share-target`, статус todo). **Тестів фічі в legacy немає**: у `app/test/` немає посилань на `ShareBridge`, `ShareHostApi`, `SharePayload`, `ShareScreen`, `ACTION_SEND`, у `app/test/fixtures/` немає share-фікстур, тож `fixtures/share-target.json` виведено з коду. Здогадки позначено «не перевірено».

## Призначення

Приймає системний Share на Android (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`), копіює вкладені `content://` у кеш додатка і віддає `SharePayload` у UI, який зберігає запис (`ui-capture`) і повертає користувача в додаток-джерело.

## Публічний API

**Manifest.** Один activity: `<activity android:name=".MainActivity" android:exported="true" android:launchMode="singleTop" android:taskAffinity="" …>`. На ньому фільтр лаунчера (`android.intent.action.MAIN` + `android.intent.category.LAUNCHER`) і два share-фільтри з `android:label="Save to Share Archive"` — це ім'я в системній шторці Share:

- `android.intent.action.SEND` + `android.intent.category.DEFAULT`; `<data android:mimeType>`: `text/plain`, `image/*`, `video/*`, `audio/*`, `application/pdf`, `*/*`.
- `android.intent.action.SEND_MULTIPLE` + `android.intent.category.DEFAULT`; mime: `image/*`, `video/*`, `*/*`.
- `intent.type` вхідного intent ніде не читається (mime дає `ContentResolver.getType(uri)`); спеціальних дозволів для Share немає.

**Увімкнення / вимкнення.** У legacy **немає** перемикача share-target у рантаймі: фільтр статичний; у репозиторії немає `setComponentEnabledSetting`, `<activity-alias>` чи налаштування (пошук `shareTarget|share_target|ShareTarget` в `app/lib` дає лише `takePendingShare`). Вимкнення в порті — це нова поведінка, а не перенесення (типовий механізм Android: `<activity-alias>` із фільтром + `PackageManager.setComponentEnabledSetting`).

**`object ShareIntents`** (`ShareIntents.kt`)

- `isShare(intent: Intent?): Boolean` — `intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE`.
- `read(context: Context, intent: Intent): SharePayload` — `suspend`, тіло в `withContext(Dispatchers.IO)`, результат завжди не-null. Кроки:
  1. `text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()` — `android.intent.extra.TEXT`.
  2. `subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)` — `android.intent.extra.SUBJECT`.
  3. `uris = streamUris(intent)`.
  4. `dir = File(context.cacheDir, "shared/${System.currentTimeMillis()}")`, `mkdirs()` (результат не перевіряється).
  5. `files = uris.mapIndexedNotNull { index, uri -> copy(context, uri, dir, index) }` — послідовно, в одному потоці IO.
  6. `SharePayload(text = text, subject = subject, files = files)`. Інші extras (`EXTRA_HTML_TEXT`, `EXTRA_TITLE` тощо) не читаються.

`streamUris(intent: Intent): List<Uri>` (private):

- `ACTION_SEND_MULTIPLE` → `getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)` (SDK ≥ 33) або deprecated `getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)`; результат `list.orEmpty()`. ClipData тут **не** використовується.
- `ACTION_SEND` → `getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)` або deprecated-варіант; не-null → `listOf(single)`.
- Якщо `EXTRA_STREAM` нема (коментар у коді: «Some apps only put the URI into ClipData») → `intent.clipData ?: return emptyList()`; `(0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }`.

`copy(context: Context, uri: Uri, dir: File, index: Int): SharedFile?` (private; усе тіло в `runCatching { … }.getOrNull()`):

1. `resolver.query(uri, null, null, null, null)` → `OpenableColumns.DISPLAY_NAME` і `OpenableColumns.SIZE` (останній — лише коли колонка є й не NULL).
2. `mime = resolver.getType(uri)` (може бути `null`).
3. `safeName = (name ?: uri.lastPathSegment ?: "file-$index").substringAfterLast('/').replace(Regex("[\\\\/:*?\"<>|]"), "_")` — символи `\ / : * ? " < > |` замінюються на `_`.
4. `target = File(dir, "$index-$safeName")`.
5. `resolver.openInputStream(uri)?.use { input -> target.outputStream().use { input.copyTo(it) } } ?: return@runCatching null`.
6. `SharedFile(path = target.absolutePath, name = safeName, mime = mime, size = size ?: target.length())`.

**`class MainActivity : FlutterActivity(), ShareHostApi`** — стан лише в RAM: `pendingIntent: Intent? = null`, `flutterApi: ShareFlutterApi? = null`, `createdForShare = false`.

- **Холодний старт** — `configureFlutterEngine(flutterEngine)`: `ShareHostApi.setUp(messenger, this)`, `flutterApi = ShareFlutterApi(messenger)`, далі `if (ShareIntents.isShare(intent)) { pendingIntent = intent; createdForShare = true }`. Колбек не летить: payload чекає, доки Dart не викличе `takePendingShare()`.
- **Теплий старт** — `onNewIntent(intent)` (activity вже створено; `launchMode="singleTop"`): `super.onNewIntent(intent)`; `setIntent(intent)`; не-share → `return`; `pendingIntent = intent`; `flutterApi ?: return`; `CoroutineScope(Dispatchers.Main).launch { runCatching { api.onShareReceived() } }` — тільки сигнал «забери», без даних; помилки ковтаються.
- `suspend fun takePendingShare(): SharePayload?` — `pendingIntent ?: return null`; `pendingIntent = null` (очищається **до** читання); `ShareIntents.read(applicationContext, shareIntent)`.
- `finishShare()` — `if (createdForShare) { createdForShare = false; finish() } else { moveTaskToBack(true) }`: activity, стартована заради Share, закривається; уже запущений додаток лише йде у фон.
- Зберігання pending: тільки поле в пам'яті, без диска; другої копії в Dart немає. Після завершення процесу до `takePendingShare()` share втрачено.

**Канал (Pigeon, `BasicMessageChannel`)**

| Канал                                                              | Напрямок      | Тип                     |
| ------------------------------------------------------------------ | ------------- | ----------------------- |
| `dev.flutter.pigeon.share_archive.ShareHostApi.takePendingShare`   | Dart → Kotlin | `Future<SharePayload?>` |
| `dev.flutter.pigeon.share_archive.ShareHostApi.finishShare`        | Dart → Kotlin | `Future<void>`          |
| `dev.flutter.pigeon.share_archive.ShareFlutterApi.onShareReceived` | Kotlin → Dart | `void`, без аргументів  |

Дані (у дужках — порядок у wire-списку Pigeon): `SharePayload { String? text; String? subject; List<SharedFile> files }` (`[text, subject, files]`); `SharedFile { String path; String name; String? mime; int? size }` (`[path, name, mime, size]`).

**Dart: `class ShareBridge implements ShareFlutterApi`** (`share_bridge.dart`) — те, що бачить UI; `export 'share_api.g.dart' show SharePayload, SharedFile`.

| API                                 | Поведінка                                                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ShareBridge({ShareHostApi? host})` | host ін'єктується (для тестів, але їх немає)                                                                           |
| `static bool get supported`         | `Platform.isAndroid`; на інших платформах усе нижче — no-op                                                            |
| `Stream<SharePayload> get payloads` | `StreamController<SharePayload>.broadcast()`; doc: «Payloads in arrival order: the launch intent first, then new ones» |
| `Future<void> start()`              | `if (!supported) return; ShareFlutterApi.setUp(this); await _drain();` — доставляє intent, яким стартував додаток      |
| `void onShareReceived()`            | `unawaited(_drain())`                                                                                                  |
| `Future<void> finish()`             | `if (supported) await _host.finishShare();`                                                                            |
| `Future<void> _drain()`             | `payload = await _host.takePendingShare(); if (payload != null) _controller.add(payload);`                             |

- Підключення (лише рядки): `shareBridgeProvider` = `Provider<ShareBridge>((ref) => ShareBridge())` (`features/common/providers.dart`); у корені (`app/lib/app.dart`) — `bridge.payloads.listen((payload) => _router.push('/share', extra: payload))`, потім `unawaited(bridge.start())`, у dispose — `_shares?.cancel()`.
- `ShareScreen({required SharePayload payload})` на маршруті `/share`: `text = payload.text ?? payload.subject`; `files` → `CaptureFile(path: f.path, name: f.name, mime: f.mime)` (`size` відкидається); `close()` = `await finish()` → `context.go('/inbox')`, прив'язана до кнопки Cancel і викликається після збереження; `Created()` → `l10n.saved`, `Duplicate()` → `l10n.alreadySaved`.

**Помилки**

- `copy`: будь-який виняток → `null`, файл мовчки пропущено (частково скопійований файл може лишитися в кеші).
- `onShareReceived` (Kotlin → Dart): `runCatching`, помилки ковтаються.
- Виняток у `takePendingShare` поза `copy` → Dart кидає `PlatformException` (`code: 'error'`; `_extractReplyValueOrThrow` дає ще `'channel-error'` / `'null-error'`); у мосту немає try/catch, тож помилка `_drain()` необроблена; pending уже очищено — share втрачено.

## Стан і побічні ефекти

- **RAM**: `pendingIntent`, `createdForShare` у activity.
- **Файли**: кеш додатка `cache/shared/<System.currentTimeMillis()>/<index>-<safeName>` (поза vault, не синхронізується). Прибирання `cache/shared/` у прочитаних файлах **немає**; чи прибирає його споживач — не видно (неоднозначно). **Порт** (DECISIONS «Share-перехоплювач»): перед копіюванням нової шари плагін видаляє лише теки `cache/shared/<epoch-ms>`, старші за 24 год; свіжі, нечислові й поточна не чіпаються.
- **Vault**: сама фіча нічого не пише; запис створює `ui-capture` — `Vault.createItem(CaptureInput)` копіює файли в `media/`.
- **Мережа**: нема. **Нативні виклики**: `ContentResolver.query` / `getType` / `openInputStream` на кожен URI; `finish()` або `moveTaskToBack(true)` (закриває чи ховає весь додаток, а не лише екран Share).

## Крайові випадки й гілки

- `text/plain` → `SharePayload(text, subject: null, files: [])`.
- URL в `EXTRA_TEXT` → просто рядок, плагін його не парсить (далі `Vault.createItem` розпізнає `firstUrl(text)`).
- `EXTRA_SUBJECT` без `EXTRA_TEXT` → `text == null`; `ShareScreen` бере subject. З обома — subject у UI відкидається.
- Текст + потік (фото з підписом) → заповнені і `text`, і `files`.
- Кілька об'єктів (`ACTION_SEND_MULTIPLE`) → порядок `EXTRA_STREAM` збережено; `index` в імені файла = позиція в списку.
- `content://` (файли, зображення) → копіюються; без `DISPLAY_NAME` ім'я = `uri.lastPathSegment` (декодований, обрізаний за останнім `/`), без нього — `file-$index`.
- Один URI не читається (провайдер відкликав доступ, потік `null`) → мовчки пропущено, решта зберігає свої індекси (`0-a.jpg`, `2-c.jpg`).
- `ACTION_SEND` без `EXTRA_STREAM`, з `ClipData` → URI з ClipData; `ACTION_SEND_MULTIPLE` без `EXTRA_STREAM` → `files: []` навіть коли ClipData є.
- Порожній payload (немає extras) → не-null `SharePayload`, `/share` відкривається порожнім; далі `Vault.createItem` кидає `ArgumentError('Nothing to save: no text and no files.')` (тест `rejects empty input`).
- Додаток уже відкритий → `onNewIntent` → `onShareReceived()` → `_drain()` → `push('/share')`; після закриття — `moveTaskToBack(true)`.
- Холодний старт від Share → `finish()` закриває activity; старт від лаунчера, потім Share → `moveTaskToBack(true)`.
- Холодний старт від Share, потім другий Share до закриття → `createdForShare` лишається `true`, наступний `finishShare()` закриє activity.
- `onNewIntent` із не-share intent → лише `setIntent`, `pendingIntent` не чіпається.
- `onNewIntent` раніше за `configureFlutterEngine` → запам'ятовується лише `pendingIntent`; його забере `start()`.
- Вихід із `/share` системним «назад» → `finish()` не викликається, `createdForShare` лишається (висновок із рядків підключення; `PopScope` у `share_screen.dart` немає).
- Share-target вимкнено → у legacy неможливо (перемикача немає).
- Не-Android → `supported == false`, усе no-op.
- Два Share поспіль → кожен `_drain()` бере щонайбільше один payload; порядок при паралельних drain код не гарантує (тестами не покрито).
- `file://` окремо не обробляється — той самий `openInputStream` (на пристрої не перевірено).

## Залежності

- MAP: `—` — фічі потрібні лише Android `Intent` і `ContentResolver`.
- `ui-capture` — споживач: `ShareScreen`, `CaptureInput` / `CaptureFile`, `Vault.createItem` (в MAP `ui-capture` залежить від `share-target, pipeline`).
- `ui-shell` — кореневе підключення: провайдер, підписка `payloads` → `/share`, `start()`.
- `pipeline` — лише через `ui-capture` (після збереження).

## Що НЕ можна перенести 1:1

- **Pigeon-канал → плагін Tauri.** `BasicMessageChannel` `dev.flutter.pigeon.share_archive.*` не переноситься: `takePendingShare` / `finishShare` — команди плагіна, `onShareReceived` — подія без даних, яку адаптер `platform/*` знову перетворює на потік `payloads` + `start()` / `finish()` (mock для браузера й тестів — за CONVENTIONS).
- **`MainActivity : FlutterActivity`.** У цільовому додатку activity належить Tauri; плагін не може наслідувати її й перевизначити `configureFlutterEngine` / `onNewIntent`. Обидва хуки треба реалізувати через Android-хуки Tauri v2 — їхні назви тут не фіксую (не перевірено).
- **Manifest.** Фільтр не може лежати в маніфесті бібліотеки-плагіна так, щоб чіплятися до чужої activity: плагін не знає клас activity хоста, а відносне `.MainActivity` в маніфесті бібліотеки розв'язується в пакет плагіна (механіку merger тут не перевіряв). Тому `SEND` / `SEND_MULTIPLE`-фільтри мають бути на головній activity в Android-проєкті додатка `apps/archive`, або плагін оголошує власну тонку activity-приймач. `launchMode` і `taskAffinity` — теж рівня додатка і стосуються всього додатка. `launchMode` у шаблоні Tauri може відрізнятися від `singleTop` (не перевірено), а від нього залежить, чи прийде `onNewIntent`, чи створиться друга activity.
- **Flutter-специфіка маніфесту** — `io.flutter.embedding.android.NormalTheme`, `flutterEmbedding`, `<queries>` для `ACTION_PROCESS_TEXT` — не переноситься.
- **`finish()` / `moveTaskToBack(true)`** — плагіну потрібна посилання на activity; виклик з JS можливий лише поки WebView живий (при холодному старті — після завантаження фронтенду).
- **Шляхи файлів.** `SharedFile.path` — абсолютний шлях у кеші додатка, поза scope `tauri-plugin-fs` (`Documents/ShareArchive/**`, за MAP). JS не зможе прочитати файл сам: плагін має віддати вміст або сам скопіювати файл у `media/` запису.
- **Десктоп і браузер.** Legacy — Android-only (`Platform.isAndroid`); за CONVENTIONS JS-API плагіна однаковий скрізь, тож поза Android — `supported === false` і no-op.
- **Формат даних.** Pigeon-списки `[text, subject, files]` / `[path, name, mime, size]` → об'єкти JSON із тими самими полями; nullable-поля лишаються `null`, а не зникають.

## Відкриті питання

- Немає тестів і фікстур legacy — parity тримати на виведених фікстурах і ручній перевірці на пристрої.
- Чи потрібен перемикач share-target — у legacy його немає; рішення власника.
- Хто прибирає `cache/shared/` — у прочитаних файлах не знайдено. У порті вирішено: плагін, теки старші за 24 год (DECISIONS).
- У яку задачу (task) потрапить activity при Share, вирішує Android за прапорцями додатка-джерела; код це не визначає. Перевірити на пристрої.
- Де оголошувати фільтр (маніфест додатка чи власна activity плагіна) — вирішує реалізатор разом із розміщенням `onNewIntent`.
