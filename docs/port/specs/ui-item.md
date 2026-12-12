# ui-item — екран одного запису

Джерело: `features/item/item_screen.dart`, `item_media.dart`, `video_screen.dart` (Share-Archive, Flutter). Тестів на сам екран немає; детерміновані частини покриті `player_test.dart` (`formatSpeed`) і `fetch_test.dart` (`missingVideo`, відеоспостереження). Ціль: `apps/archive`, секція F3 у MAP.md (`ui-inbox`).

## Призначення

Показати один запис (текст, посилання, файли, AI-шари, транскрипт, теми), дати дії над ним (закладка, копіювання, видалення, теми, fact check, підсумок, повтор кроків) і показати стан обробки кроків.

## Публічний API (Dart → TS)

- `ItemScreen({itemId})`: читає `itemsProvider` → `findEntry(entries, id)`. Вхід: id. Вихід: екран. Якщо `entries == null` → `LoadingState`; якщо запису немає → `EmptyState` (`itemGoneTitle`/`itemGoneBody`).
- `ItemCover(item)`: `videoOf(item)` (перший `isVideo`), `thumbnailOf(item)` (`role == 'thumbnail'`). Без відео й мініатюри — нічого не рендерить. Тап по обкладинці з відео → `openVideo`.
- `openVideo(context, path, {mime})`: на Android — `VideoScreen` (повноекранний діалог), інакше — системний плеєр (`OpenFilex`).
- `VideoScreen({path, mime})`: плеєр, без запису у vault.
- `FoldedText({title, text, lines=8, markdown})`: згортка довгого тексту.
- `ItemSteps(entry)`: рядки статусу кроків; `SummarizeButton(entry)`: кнопка AI-підсумку.
- Чисті функції: `formatDuration(seconds)` (`1:05`, `1:02:05`, округлення до секунди), `formatSpeed(speed)` (`1x`, `1.25x`), `fetchedBody(markdown)` (зрізає перший рядок `# ...`, trim), `missingVideo(item)`, `ItemSteps._summary(l10n, status)`.
- `showFactCheckSheet(context, entry)`: modal-шторка на 85% висоти, `FactCheckRunner`; звіт зберігається з записом (логіка в `ui-search`/research).

Помилки: UI не кидає; `SummarizeButton` ловить будь-яку помилку і показує `aiErrorText(...)` у SnackBar. Відеоплеєр при збою ініціалізації показує `videoCannotPlay` + `openInOtherApp`.

## Порядок секцій (як у коді)

AppBar: Fact check · Bookmark · Copy text · Delete. Тіло (зверху вниз):

1. Мета: іконка типу + `savedAt(day, date, time)`.
2. Заголовок (`title` = `entry.title`), якщо є.
3. Посилання (`_LinkLine`), якщо є `url` → відкриває зовнішній застосунок.
4. Нотатка користувача (`userNote`) — з лівою лінією.
5. AI-підсумок (`aiSummary`) — звичайний текст.
6. Ключові пункти (`keyPoints`) — заголовок `Key points`, bullets.
7. Outline: секції `heading` + `points`.
8. Теги `#tag`, через два пробіли.
9. Обкладинка відео / мініатюра `ItemCover`.
10. Зображення (`isImage` і не `thumbnail`), `fitWidth`; помилка → порожньо.
11. Файли (не image, не subtitles, не role `video`) — `_FileTile` з розміром.
12. Тіло-прев'ю `entry.preview`, якщо непорожнє і не дорівнює `url` (`bodyFromFetched`).
13. Завантажений текст (`fetched` = `content.md` без першого `#`): заголовок `Video description` (kind `video`) або `Downloaded text`; 14 рядків, якщо `bodyFromFetched`, інакше 6; markdown.
14. Транскрипт (`entry.transcript`), `FoldedText` із 8 рядками.
15. Divider → `Topics` (FilterChip на кожен проєкт + `New topic`).
16. Збережений fact check (`_SavedFactCheck`): заголовок, `Checked {date}`, `Check again`, звіт.
17. `SummarizeButton`.
18. `ItemSteps` — статус кроків (внизу).

Примітка: закладка і fact check — в AppBar, а не в тілі. Окремої дії «Поділитися» немає; є копіювання тексту (`Copy text`) і відкриття посилання/файлів.

## Дії і що вони пишуть

| Дія                                            | Виклик                                                                            | Запис у vault                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Fact check (AppBar)                            | якщо проєкт приватний → SnackBar `privateItemNoAi`; інакше шторка                 | звіт зберігається з записом (research)                                 |
| Bookmark                                       | `setPinned(id, pinned: !pinned)`                                                  | `item.json` → `pinned`                                                 |
| Copy text                                      | `Clipboard` (текст `preview`, інакше `url`) → SnackBar `Copied`                   | немає                                                                  |
| Delete                                         | діалог `deleteItemTitle`/`deleteItemBody` (Cancel / Delete) → `delete(id)`, `pop` | запис переїжджає в кошик (`trash`)                                     |
| Посилання                                      | `launchUrl` externalApplication                                                   | немає                                                                  |
| Файл                                           | `OpenFilex.open(path, mime)`                                                      | немає                                                                  |
| Теми (чіп)                                     | `setProjects(id, ids)` ± id проєкту                                               | `item.json` → `projectIds`                                             |
| New topic                                      | `showNewTopicDialog` → додає id                                                   | `projectIds`                                                           |
| Check again / Summarize                        | див. вище                                                                         | AI-шари (`aiSummary`, `keyPoints`, outline) через `pipeline.summarize` |
| Retry (крок)                                   | `pipeline.retry(id, step: fetch                                                   | transcribe)`, для enrich — `retry(id)`                                 | статус кроку → `pending` |
| Download now / Download video / Download again | `pipeline.downloadNow(id)`                                                        | статус `fetch` → `pending` із примусовим відео                         |
| Sign in (Instagram)                            | `InstagramLoginScreen` → при успіху `retryInstagram()`                            | cookies — приватне сховище (поза vault)                                |

Заборона приватних тем: `Summarize` і `Fact check` перевіряють `projectIds` проти приватних тем і не відправляють запис у AI.

## Стани

- Підсумок над кроками: `Processing: not started` (порожній status) · `Processing: queued` (усі `pending`) · `Processing: {done} of {total} steps done` (done або skipped).
- Крок `fetch`: `running` → `Downloading…{pct}`; `pending` + metered + url → `The video waits for Wi-Fi` + `Download now`; `pending` + url → `Download: queued`; `failed` → `Download failed: {error}` + `Retry` (на Android з помилкою Instagram: `instagramNeedsSignIn` / `instagramSessionEnded` + `Sign in`); `done`/`skipped` + `missingVideo` → `The video is not downloaded` + `Download video`; `done`/`skipped` + нічого не завантажено → `Nothing was downloaded from the link` + `Download again`.
- Крок `transcribe`: `running` → `Transcribing…{pct}`; `waiting_quota` → `Transcript waits for the free Groq limit to reset`; `failed` → `Transcription failed: {error}` + `Retry`; `skipped` + noKey → `Add a free Groq key in Settings to get a transcript`; `skipped` + noSpeech → `No speech found`.
- Крок `enrich`: `failed` → `AI processing failed: {error}` + `Retry`; `waiting_quota` → `AI summary waits for the free limit to reset`; `skipped` + noSpeech → `No speech and hardly any text: not summarized. Tap Summarize to do it anyway`; `skipped` → `Not sent to AI: the topic is local-only`; `pending` → залежить від `EnrichStep.readiness` (waitingForDownload / waitingForTranscript / needsContent / noSpeech / ready).
- `running` для `enrich` рядка не показує; спінер є лише на кнопці `Summarizing…`.
- `done` для fetch/transcribe/enrich рядка не показує.
- Відео: ініціалізація → спінер; помилка → `This video cannot be played here` + `Open in another app`.

Прогрес: `downloadProgressProvider[id]`; від'ємне (-1) — без відсотків.

## Крайові випадки (по одному рядку)

- Запис видалено під час перегляду → `This item is gone` / `It was deleted or moved to the trash.`
- `url` є, але `text.trim() == url` → прев'ю не показувати, завантажений текст до 14 рядків.
- Відео-посилання без файлу (режим Never, пропуск, старі записи) → `missingVideo`: true.
- Відео-посилання з `media.isVideo` → `missingVideo`: false.
- Тіло без `url` (нотатка) → кроки fetch/transcribe `skipped`, без рядків завантаження.
- Довгий текст: згорнутий, якщо `length > 600` або рядків більше за `lines`; `Show all`/`Show less`.
- Markdown згорнутий: `maxBlocks = ceil(lines/2)`.
- Заголовок `# ...` у `content.md` не дублюється (`fetchedBody`).
- Fact check / Summarize в приватній темі → SnackBar, без виклику.
- Instagram-кейси лише на Android; на інших платформах падають у загальний `Download failed`.
- Швидкості відтворення: 0.5, 0.75, 1, 1.25, 1.5, 2.
- Відеоплеєр: ліва/права третина ±10 с (з обмеженням 0 і тривалістю); середина — показати/сховати керування; керування ховається через 3 с під час відтворення; сек-мітка `+10`/`-10` 700 мс.
- Гучність: кнопка лише перемикає 0 ↔ 1 (попередній рівень не зберігається).
- Зображення з помилкою → `SizedBox.shrink()`, без помилки в UI.

## Залежності від інших фіч (MAP.md)

- `vault`: `ItemEntry`, `Item` (поля `pinned`, `projectIds`, `status`, `errors`, `media`, `outline`, `tags`, `durationSec`), `setPinned`, `setProjects`, `delete`.
- `pipeline`: `retry`, `downloadNow`, `summarize`, `retryInstagram`, `downloadProgressProvider`, `meteredProvider`, `EnrichStep.readiness`, `FetchRunner.gotNothing`, константи помилок (`instagramSignIn`, `instagramSessionEnded`, `noKey`, `noSpeech`).
- `video-dl` / `detect` (`prefersYtDlp`) — `missingVideo`.
- `ui-search` (research): `showFactCheckSheet`, `FactCheckRunner`, `FactCheckReportView`, `factCheckProvider`, `aiErrorText`.
- `ui-topics`: `showNewTopicDialog`, проєкти, приватні теми (`privateTopicIdsProvider`).
- `ig-session` (todo, не чіпати): `InstagramLoginScreen`. Кнопка `Sign in` — заглушка до ig-session.
- `core`: `dayLabelOf`, `dateLabelOf`, `timeLabel`, `formatBytes`, `dayOf`.
- `ui-inbox` (common): `kindIcon`, `fileIcon`, `MarkdownText`, `LoadingState`, `EmptyState`, `AppIcons`, `AppColors`.

## Що НЕ можна перенести 1:1 і чому

- Відеоплеєр: `video_player` (Flutter, Android) → у Tauri-WebView `<video>` із asset-протоколом (лише `Documents/ShareArchive/**`); жести (3 зони) і `VideoProgressIndicator` — реалізувати в HTML/CSS. Перевірити підтримку HEVC/mp4 у WebView Android.
- Відкриття файлу `OpenFilex` → opener-плагін Tauri (системний застосунок).
- `url_launcher` → opener; посилання відкривається зовні, як у Flutter.
- `Image.file` / мініатюри → asset-протокол Tauri з тим самим scope.
- `Platform.isAndroid`-гілки (Instagram, in-app плеєр) — на десктопі Tauri поведінка інша; потрібне явне рішення.
- `SelectionArea` → CSS `user-select: text` на тілі.
- `Clipboard` → `navigator.clipboard` (вимагає user gesture; у Tauri потрібен дозвіл clipboard).
- `MaterialLocalizations` closeButtonLabel («Close») — не з ARB; у `apps/archive` взяти з `i18n`.
- Instagram-вхід (`InstagramLoginScreen`, cookies) — не переносити без окремого запиту (`ig-session`).
- Модальна шторка `DraggableScrollableSheet` → `Sheet` із `packages/ui` (правила Study: bottom sheet у compact).
- Швидке копіювання: логіка `copyText` без змін.

## Англійські рядки UI (ARB, `app_en.arb`)

Заголовки/кнопки: Fact check · Check again · Bookmark · Remove bookmark · Copy text · Copied · Delete · Cancel · Delete this item? · It moves to the trash. Items in the trash are removed after 30 days. · Key points · Topics · New topic · Summarize · Summarize again · Summarizing… · Retry · Download now · Download again · Download video · Sign in · Show all · Show less · Video description · Downloaded text · Transcript · Playback speed · Open in another app · This video cannot be played here · This item is gone · It was deleted or moved to the trash. · This item is in a private topic and is never sent to AI. · Checked {date} · {day}, {date} at {time} · Processing: not started · Processing: queued · Processing: {done} of {total} steps done · Downloading…{percent} · Download: queued · The video waits for Wi-Fi · Download failed: {error} · The video is not downloaded · Nothing was downloaded from the link · Instagram shows this post only to signed-in people · The Instagram session ended. Sign in again in Settings · Transcribing…{percent} · Transcript waits for the free Groq limit to reset · Transcription failed: {error} · Add a free Groq key in Settings to get a transcript · No speech found · AI processing failed: {error} · AI summary waits for the free limit to reset · Not sent to AI: the topic is local-only · AI summary will appear once the page or video is downloaded · AI summary will appear after the transcript · Nothing to summarize yet · No speech and hardly any text: not summarized. Tap Summarize to do it anyway

`{percent}` = ` N%` (з пробілом) або порожньо; `{done}`/`{total}` — числа.

## Відкриті питання

- `delete` і `setPinned` описані тут за назвами з UI; точну поведінку (кошик, `pinned` у JSON) перевірити у `vault`-специфікації.
- Для `EnrichStep.readiness` і `FetchRunner.gotNothing` потрібні правила з `pipeline`; тут не описані.
- Чи показувати на десктопі кнопку Sign in для Instagram (зараз лише Android).
