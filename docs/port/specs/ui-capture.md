# ui-capture — шторка збереження (F3)

Джерело: `app/lib/features/capture/{capture_composer,capture_sheet,share_screen}.dart`. Інше — лише сигнатури: `app/lib/vault/vault.dart` (`CaptureInput`, `CaptureFile`, `CreateResult`, `Created`, `Duplicate`, `Vault.createItem`), `app/lib/vault/item.dart` (`Item`, `MediaFile`), `app/lib/features/common/providers.dart`, `app/lib/features/common/pipeline.dart` (`PipelineStatus`), `app/lib/platform/share_bridge.dart` + `share_api.g.dart` (`SharePayload`, `SharedFile`), `app/lib/downloaders/detect.dart`. Тести: `app/test/app_test.dart` (єдиний тест самого UI) і кейси з `CaptureInput` у `app/test/{vault,fetch,enrich}_test.dart` (у `round5_test.dart` та `archive_tools_test.dart` він лише готує дані). Фікстур для capture у `app/test/fixtures/` немає. Пропозиція цілі: `apps/app/src/features/capture` + команда збереження (`inbox.add`, `modules/inbox`).

## Призначення

Одна форма `CaptureComposer` («Save to archive») у двох оболонках — нижня шторка з FAB екрана Inbox і повноекранний `ShareScreen` для Android Share. Зберігає посилання, текст або файли з нотаткою, темою і прапорцем «Don't download video», закривається, показує snackbar і запускає конвеєр. Сама нічого не обробляє і статусу обробки не показує.

## Що екран робить від початку до кінця

**Стан `_CaptureComposerState`** (лише в пам'яті, при закритті зникає): `_text` (`TextEditingController`, `widget.initialText ?? ''`), `_note`, `_files` (копія `widget.initialFiles`), `_projectId` (`String?`, null = «Auto»), `_showNote = false`, `_skipVideo = false`, `_saving = false`, `_error` (`String?`). Похідні, перераховуються на кожен символ (`_text.addListener(() => setState(() {}))`): `_hasLink = RegExp(r'https?://', caseSensitive: false).hasMatch(_text.text)` і `_canSave = !_saving && (_text.text.trim().isNotEmpty || _files.isNotEmpty)`. Поля заголовка немає (заголовок дає `enrich` → `aiTitle`). Створити нову тему з форми не можна.

**Стани**

1. **closed** — віджета немає; наступне відкриття починається з порожньої форми (у Share — знову з payload).
2. **opened from FAB** — `showCaptureSheet(context)`: FAB з tooltip `captureTooltip` (`inbox_screen.dart:53`) і кнопка `saveALink` у порожньому стані (`:78`). Заголовок `saveToArchive`, `CaptureComposer(autofocus: true)`.
3. **opened from share** — маршрут `/share` (`app.dart:99`, `ShareScreen(payload: state.extra! as SharePayload)`); `app.dart:124` слухає `ShareBridge.payloads` і на кожен payload робить `_router.push('/share', extra: payload)`. `initialText = payload.text ?? payload.subject`, `initialFiles` з `payload.files`, `autofocus` лишається `false`.
4. **editing** — текст, вставка, файли, нотатка, тема, перемикач. «Save» активна за `_canSave`.
5. **saving** — `_saving = true`, `_error = null`, на кнопці спінер 20×20 (`strokeWidth: 2`); іде `ref.read(itemsProvider.notifier).create(CaptureInput(...))`.
6. **saved** (`Created`) — `widget.onSaved(result)`: оболонка закривається, snackbar `saved`.
7. **duplicate** (`Duplicate`) — те саме, snackbar `alreadySaved`.
8. **error** — `_error` червоним (`AppColors.danger`); форма лишається відкритою, введене не втрачається.

**Елементи керування** (зверху вниз) і що вони викликають:

| Елемент                                                                                                                                                                  | Дія                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| `TextField(_text)`: hint `captureHint`, `autofocus: widget.autofocus`, `minLines: 3`, `maxLines: 8`, multiline                                                           | —                               |
| «Paste» (`OutlinedButton.icon`)                                                                                                                                          | `_paste`                        |
| «Attach files» (`OutlinedButton.icon`)                                                                                                                                   | `_attach`                       |
| `_FileLine` на кожен файл (key `ValueKey(f.file.path)`): `fileIcon`, ім'я (1 рядок, ellipsis), `formatBytes(bytes)`, X з tooltip `remove`                                | `_files.removeAt(i)`            |
| «Add a note» (`TextButton.icon`) → `TextField(_note)`: `autofocus: true`, 1–3 рядки, hint `noteHint`, fadeIn `AppMotion.fast`; назад не ховається                        | `_showNote = true`              |
| `SwitchListTile(_skipVideo)` «Don't download video» / «Keep only the preview and description», лише якщо `_hasLink`                                                      | `setState`                      |
| Стрічка `_TopicChip` (h 36), лише якщо `projects.isNotEmpty`: `autoTopic` (selected ⇔ `_projectId == null`), потім чип `pr.name` на кожен `Project` з `projectsProvider` | `_projectId = null` або `pr.id` |
| `FilledButton` «Save» (поки `_saving` — спінер)                                                                                                                          | `_canSave ? _save : null`       |

- `_paste`: `Clipboard.getData(Clipboard.kTextPlain)`, `value = data?.text?.trim()`. null або порожньо → `_error = clipboardEmpty`, поле не змінюється. Інакше `current = _text.text.trim()`, `_text.text = current.isEmpty ? value : '$current\n$value'`, курсор у кінець, `_error = null`.
- `_attach`: `FilePicker.pickFiles()` без параметрів; `picked.isEmpty` → вихід без змін (стара помилка лишається). Кожен `PlatformFile` → `_toLocalPath(f)`; null пропускається; інакше `PendingFile(CaptureFile(path: local, name: f.name), f.lengthSync() ?? await File(local).length())` (mime не передається). `_error = added.length < picked.length ? someFilesUnreadable : null`.
- `_toLocalPath`: `f.path != null` → як є; інакше копіює `f.readAsByteStream()` у `<tmp>/picked/<microsecondsSinceEpoch>/<f.name>`; ловить лише `FileSystemException` → null.
- `_save`: `setState(_saving = true, _error = null)` → `create(CaptureInput(...))` → `widget.onSaved(result)`; `on Exception catch (e)` → `_error = notSaved('$e')`; `finally`: `if (mounted) setState(() => _saving = false)`.

**Поля, які йдуть у `Vault.createItem` (`CaptureInput`)**

- `text: _text.text` — дослівно, без trim; vault пише його в `raw.txt`.
- `files: [for (final f in _files) f.file]` — `CaptureFile(path, name, mime?)`; `bytes` у запис не йде.
- `note: _note.text` — завжди рядок; `''`, якщо нотатку не відкривали.
- `projectId: _projectId` — null означає «Auto» (вирішує класифікатор); у JSON потрапляє в `projects[].id`.
- `skipVideo: _skipVideo && _hasLink` — прапорець без посилання в тексті не надсилається.

**Одразу після збереження**: `ItemsNotifier.create` викликає `Vault.createItem`, потім `lastCreatedProvider.set(result.item.id)` (стрічка один раз анімує новий рядок, `item_row.dart:137`) і `unawaited(pipelineProvider.notifier.kick())` (`providers.dart:60`). Оболонка закривається ще до цього — обробку вона не показує. Стан обробки живе в `Item.status` (`Map<String, String>`: кроки `fetch`, `transcribe`, `enrich` зі значеннями `pending`, `running`, `done`, `failed`, `skipped`, `waiting_quota`) і `Item.errors` (остання помилка кожного кроку).

## Чим `share_screen.dart` відрізняється від `capture_sheet.dart`

|                         | `capture_sheet.dart`                                                                                                                                | `share_screen.dart`                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Оболонка                | `showModalBottomSheet(isScrollControlled: true, useSafeArea: true)`, відступ знизу `AppSpace.gutter + MediaQuery.viewInsetsOf(sheetContext).bottom` | `Scaffold` + `AppBar(leading: X, tooltip cancel)` + `SafeArea` + `SingleChildScrollView`             |
| Хто відкриває           | Inbox: FAB і кнопка порожнього стану                                                                                                                | маршрут `/share`; payload приходить із `ShareBridge`                                                 |
| Початкові дані          | порожньо, `autofocus: true`                                                                                                                         | `initialText`, `initialFiles`, `autofocus: false`                                                    |
| Файли                   | з пікера, `bytes` читається з диска                                                                                                                 | `PendingFile(CaptureFile(path: f.path, name: f.name, mime: f.mime), f.size ?? 0)`                    |
| Після `onSaved`         | `Navigator.of(sheetContext).pop()`, потім `showSaveResult`: snackbar 4 с (`persist: false`) з дією «Open» → `context.push('/item/$id')`             | snackbar 900 мс без дії → `Future.delayed(500 мс)` → `ShareBridge.finish()` → `context.go('/inbox')` |
| Закриття без збереження | свайп або тап поза шторкою                                                                                                                          | X → `close()`: `finish()` + `/inbox`                                                                 |
| Месенджер               | `ScaffoldMessenger.maybeOf(context)`; null → без snackbar                                                                                           | `ScaffoldMessenger.of(context)`                                                                      |

## Публічний API

- `showCaptureSheet(BuildContext context) → Future<void>`; `showSaveResult(BuildContext context, CreateResult result) → void`.
- `CaptureComposer({Key? key, required void Function(CreateResult result) onSaved, String? initialText, List<PendingFile> initialFiles = const [], bool autofocus = false})`; `ShareScreen({Key? key, required SharePayload payload})`.
- `class PendingFile { const PendingFile(this.file, this.bytes); final CaptureFile file; final int bytes; }`.
- `ItemsNotifier.create(CaptureInput input) → Future<CreateResult>`; `Vault.createItem(CaptureInput input) → Future<CreateResult>` — `Created(item)` або `Duplicate(item)`.
- `CaptureInput({String? text, List<CaptureFile> files = const [], String? note, String? projectId, bool skipVideo = false})`, `bool get isEmpty => (text?.trim().isEmpty ?? true) && files.isEmpty`; `CaptureFile({required String path, required String name, String? mime})`.
- `Vault.createProject(String name, {String description = '', bool localOnly = false}) → Future<Project>`, `Vault.listProjects() → Future<List<Project>>`; `ProjectsNotifier.create(...)` викликається лише з `topics/new_topic_dialog.dart:66`. `Project`: `id`, `name`, `description`, `archived`, `localOnly`.
- `ShareBridge`: `static bool get supported => Platform.isAndroid`, `Stream<SharePayload> get payloads`, `Future<void> start()`, `Future<void> finish()`. `SharePayload({String? text, String? subject, required List<SharedFile> files})`, `SharedFile({required String path, required String name, String? mime, int? size})`.
- Визначення типу: `Uri? firstUrl(String text)` (перший http(s) URL без кінцевої пунктуації), `bool isBareUrl(String text)` (текст — рівно один URL), `DetectedSource detectSource(Uri url)` (`.platform`, `.kind`), `Uri canonicalizeUrl(Uri url)` (без tracking-параметрів і фрагмента), `Vault._kindFor({required String text, required List<Map<String, Object?>> media, required DetectedSource? detected}) → String`.
- `PipelineNotifier.kick({bool force = false})`; стани `PipelineIdle`, `PipelineRunning`, `PipelinePaused`, `PipelineNeedsKey`, `PipelineKeyRejected`, `PipelineWaitingQuota`, `PipelineOffline`.

**Помилки**: форма ловить лише `Exception` з `_save`. `Error` (зокрема `ArgumentError`) і винятки з `_attach` формою не ловляться. Порожній ввід → `ArgumentError` з `createItem` (через UI недосяжно через `_canSave`). Порожній буфер → `clipboardEmpty`; нечитаний файл → `someFilesUnreadable`.

## Точні рядки (ARB, `en`)

Save to archive · Paste a link or write something · Paste · Attach files · Add a note · Why you saved this · Don't download video · Keep only the preview and description · Auto topic · Remove · Save · Saved · Already saved · Open · Cancel · Clipboard has no text. · Some files could not be read. · Not saved: {error} · FAB `captureTooltip`: Save a link, text or file · `saveALink`: Save a link.

Українською (`app_uk.arb`): Зберегти в архів · Вставте посилання або напишіть щось · Вставити · Додати файли · Додати нотатку · Навіщо ви це зберегли · Не скачувати відео · Зберегти лише прев'ю та опис · Тема автоматично · Прибрати · Зберегти · Збережено · Вже є в архіві · Відкрити · Скасувати · У буфері обміну немає тексту. · Деякі файли не вдалося прочитати. · Не збережено: {error} · Зберегти посилання, текст або файл · Зберегти посилання.

## Стан і побічні ефекти

| Що                                                                                                                                                                               | Де                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Запис: `items/YYYY/MM/<id>/item.json` (`schemaVersion` 4, `createdOn` `phone` або `pc`), `raw.txt` (текст дослівно), `media/<name>` (копії файлів); спершу `*.tmp`, потім rename | `Inbox/`, синхронізується                                                                                            |
| `Duplicate`                                                                                                                                                                      | нічого не пише                                                                                                       |
| Тимчасові копії: `<tmp>/picked/<microsecondsSinceEpoch>/<name>`; файли Share — у кеші застосунку (копіює нативний міст)                                                          | поза `Inbox/`; очищення в коді capture не знайдено                                                                   |
| Мережа                                                                                                                                                                           | форма не робить запитів; після збереження — `kick()`: `fetch`, `transcribe`, `enrich`                                |
| Нативні виклики                                                                                                                                                                  | `Clipboard.getData`, `FilePicker.pickFiles`, `getTemporaryDirectory`, `ShareHostApi.finishShare`                     |
| Пам'ять                                                                                                                                                                          | `itemsProvider`, `lastCreatedProvider`, `pipelineProvider`; теми (`projects/<id>.json`) і налаштування форма не пише |

## Крайові випадки й гілки (що покривають Dart-тести)

- Порожній ввід (`CaptureInput(text: '  ')`) → `ArgumentError` — `vault_test.dart` «rejects empty input». Порожнє поле без файлів → «Save» неактивна — лише джерело.
- Голий URL → `Created`: `kind` `video`, `platform` `youtube`, `canonicalUrl` `https://youtu.be/abc` (без `utm_source`), усі кроки `pending`, каталог `items/2026/12/<id>`, `raw.txt` дослівно — `vault_test.dart` «saves a link…».
- Дублікат URL (`https://example.com/a`, потім `…/a?utm_medium=share#top`) → `Duplicate`, у vault один запис — `vault_test.dart` «returns Duplicate…». Snackbar `alreadySaved` з «Open» — лише джерело.
- Текст із URL усередині (не голий): перемикач «Don't download video» видно (`_hasLink`), але дедуплікація і `detected` у `_kindFor` діють лише для голого URL (`isBareUrl`), дедуплікація ще й без файлів (`vault.dart:144-147`) → гілка посилання для нього не спрацьовує. Що при цьому пишеться в `kind` і `source`, тестом не покрито — **не встановлено**.
- Текст без посилання (`just a note`) → `status.fetch` і `status.transcribe` = `skipped` — `fetch_test.dart` «items without a link…».
- Голий URL лишає `status.enrich` = `pending` до `fetch` — `enrich_test.dart` «enriches text items and leaves bare links for fetch».
- Спільний текст із URL: `ShareScreen` бере `payload.text` дослівно, нічого не вирізає; `text == null` → `subject`; порожній рядок не вважається null — лише джерело.
- Спільний або прикріплений файл: `kind` `file`, `media[].file` = `media/<name>`, mime за розширенням (`notes.md` → `text/markdown`, `doc.pdf` → `application/pdf`, 4 байти), `sha256` 64 символи, `text` містить вміст текстового файлу, `title` = `notes.md` — `vault_test.dart` «copies files…».
- Зображення з Share (`a.jpg`, `image/jpeg`) стає плиткою мудборда — `round5_test.dart` «tiles are photos…» (кейс moodboard).
- Тема не обрана → `projectId: null` («Auto topic»); чипи приховані, якщо `projects` порожній — лише джерело. Обрана вручну `localOnly`-тема (`projectId: 'secret'`) → модель не викликається, `status.enrich` = `skipped` — `enrich_test.dart` «local-only topics…».
- Нотатка (`note: 'for the show'`) → `item.userNote` — `vault_test.dart` «pin and topics…».
- «Don't download video» (`skipVideo: true` на `https://youtu.be/abc`) → `item.skipVideo`; після `fetch` немає відео, є thumbnail, `missingVideo(item)` — `fetch_test.dart` «Don't download…». Відео без прапорця на metered-мережі → `fetch` лишається `pending` — там само, «videos wait for Wi-Fi…».
- Вставка з буфера (`Clipboard.getData` → `https://example.com/post`) → у полі цей URL — `app_test.dart` «paste button fills the capture field» (FAB → «Paste»). Порожній буфер, нечитаний файл, помилка збереження — лише джерело.
- Офлайн: збереження локальне, мережа потрібна лише конвеєру. Довгий текст: іде дослівно, обрізає `enrich` (`maxChars = 24000`). Тестів на рівні capture немає.

## Залежності

- `share-target` (рядок MAP): `SharePayload`, `SharedFile`, `ShareBridge.finish()`, маршрут `/share`, копіювання спільних файлів у кеш. Специфікація `share-target` вже лежить поруч.
- `pipeline` (рядок MAP): збереження (`Vault.createItem`), `kick()`, кроки `fetch`/`transcribe`/`enrich`, `Item.status`/`errors`.
- `vault` (`Item`, `MediaFile`, `Project`, `listProjects`) і `ui-item` (маршрут `/item/$id`). Екран Inbox, теми та класифікатор «Auto» — ID у MAP.md не перевірено: дозволено читати лише рядок `ui-capture`; назви файлів у `docs/port/specs/` підказують `auto-topics`.
- Уже є за CONVENTIONS і `ui-news.md`: `packages/vault` (позначений готовим) і `Sheet` з `ScreenShell`; команда `inbox.add` (`modules/inbox`) там названа точкою збереження, чи реалізована — не перевірялося (TS читати не можна). Чисте UI: `_hasLink`, `_canSave`, текстова частина `_paste`, чипи тем, передзаповнення `ShareScreen`, мапа `CreateResult` → snackbar. Потребує команд і плагінів: збереження, список тем, буфер обміну, вибір файлів, `finish()`.

## Що НЕ можна перенести 1:1

- `showModalBottomSheet` + `MediaQuery.viewInsetsOf` (відступ під клавіатуру) → `Sheet` з `ScreenShell` і відступом за `visualViewport`.
- `Clipboard.getData` → `navigator.clipboard.readText()` (потрібен жест користувача) або clipboard-плагін Tauri.
- `FilePicker.pickFiles()`, `PlatformFile.path`/`readAsByteStream`, `getTemporaryDirectory` → dialog-плагін Tauri + `platform/fs`; на Android content-URI треба копіювати в кеш нативно.
- `ShareBridge` (pigeon: `ShareHostApi.finishShare`, `takePendingShare`) → плагін `share-target`; `supported` лише Android, на десктопі `/share` не існує.
- Riverpod (`itemsProvider`, `projectsProvider`, `lastCreatedProvider`), `ScaffoldMessenger` зі snackbar-дією, `go_router` (`push`, `go`), `flutter_animate` fadeIn, `SwitchListTile`, `GestureDetector`-чипи → стан, тост, роутер і CSS застосунку.
- У Dart стан обробки лежить в `item.json`; у монорепо стан фонових задач — `Inbox/queue/<id>.json` (CONVENTIONS). Що показує рядок запису — рішення `pipeline`.

## Неоднозначності й відкриті питання

1. `inbox.add` у прикладі CONVENTIONS приймає `url?`, `text?`, `topic?` і повертає `itemSchema`; `CaptureInput` має ще `note`, `files` (кілька, з `mime`), `skipVideo`, а результат — `Created`/`Duplicate`. Контракт треба звірити.
2. `Duplicate.item` — ймовірно наявний запис (док: «nothing was written»), але тіло `createItem` не читалося; тест перевіряє лише тип і кількість записів.
3. `kind` для тексту з URL усередині і для «текст + файли» одночасно — не встановлено.
4. `note` передається як `''`, а не `null`; як vault зберігає порожню нотатку — не встановлено.
5. `listProjects()`: чи ховає `archived` — не встановлено. Порядок чипів = порядок `projectsProvider` («sorted by name»).
6. `FilePicker.pickFiles()` без параметрів: один файл чи кілька — не перевірено (пакет поза репозиторієм); код обробляє список.
7. Другий Share, поки `/share` відкритий: `_router.push` додає ще один екран. Поведінку не перевірено.
8. Спостереження з джерела (тесту немає): `_save` не чекає `onSaved`, тож у Share кнопка знову активна одразу; повторний тап за 500 мс дасть `Duplicate` і другий `close()`. Баг чи паритет — рішення власника.
9. Спостереження з джерела: `_skipVideo` зберігається, поки прихований; стерти посилання і ввести нове — перемикач знову ввімкнений.
