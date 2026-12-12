# feeds — RSS/Atom і публічні стрічки (F2)

Джерело: `Share-Archive/app/lib/providers/feeds/feed_reader.dart`. Тести: `app/test/news_test.dart`. Фікстури: `app/test/fixtures/feeds/{rss.xml,youtube.xml,telegram.html}`. Ціль: `packages/providers/feeds` (логіка, без UI).

## Призначення

Читає останні записи одного `Source` з безкоштовного публічного джерела і повертає їх як `FeedEntry` для кешу новин (лише в кеші News, до збереження користувачем в архів).

## Публічний API

- `FeedEntry` (value object): `sourceId, title, url` (обов'язкові), `summary = ''`, `publishedAt?: DateTime`, `author?`, `image?`.
  - `id` = перші 16 hex SHA-1 від UTF-8 `url` (стабільний між оновленнями; тестом не покрито, порахувати в TS так само).
  - `fromJson(map)`: кастить `sourceId/title/url` (відсутні → помилка типу); `publishedAt` через `tryParse` (порожнє → null).
  - `toJson()`: `summary` пропускається, якщо порожній; `publishedAt` пишеться як UTC ISO; `author/image` — лише якщо не null.
- `interface FeedReader { read(Source): Promise<FeedEntry[]> }` — кидає `ProviderError`.
- `HttpFeedReader(limiter, http)`: реалізація. Вхід — `Source` (поля `type`, `handle`, `id`). Вихід — список у порядку джерела.
- Статичні чисті функції (найцінніші для parity-тестів):
  - `parseXmlFeed(body, sourceId)`: RSS 2.0 і Atom (включно з YouTube). Невалідний XML → `BadResponse("Not a feed: …")`.
  - `parseTelegram(html, channel, sourceId)`: пости з `t.me/s/<name>`, від новіших до старіших.
  - `looksLikeHtml(body)`: перші 2000 символів містять `<html` або `<!doctype html` (без регістру).
  - `discoverFeed(html, pageUrl)`: перший `<link rel="alternate" type=*rss|atom*>` → абсолютний URL (href проходить `decodeEntities`). Немає → null.
- Константа `feedLimits = { feeds: {perMinute: 30, perDay: 2000} }`.

Маршрутизація `read` за `source.type`:

- `rss`, `site`: handle без схеми → `https://…`. Якщо відповідь HTML → `discoverFeed` → другий запит на знайдений feed. Немає feed → `BadResponse("No RSS or Atom feed found on this page")`.
- `youtube_channel`: handle не URL → `https://www.youtube.com/feeds/videos.xml?channel_id=<handle>`.
- `subreddit`: нормалізація імені (знімає `reddit.com`, `/r/`, `/`); спершу `https://www.reddit.com/r/<name>/top/.rss?t=day`; на `BadResponse` — fallback на `top.json?t=day&limit=25&raw_json=1` (`RedditSearch.parseListing`).
- `hackernews`: Algolia `front_page`, `hitsPerPage=30`, через `HackerNewsSearch.parseHit`; hit без string `title` пропускається.
- `tg_channel`: знімає `https?://t.me/(s/)?` і перший `@`; `GET https://t.me/s/<name>`.
- інші типи → `BadResponse("<type> is not readable without Trawl")`.

Помилки (sealed `ProviderError`): `QuotaExceeded(retryAt)`, `NetworkError`, `BadResponse`.

## Стан і побічні ефекти

- Vault не змінює; FeedEntry сам не пише — кеш зберігає `NewsNotifier` (фіча news, не ця).
- Мережа: лише `GET`. Заголовки: `User-Agent: ShareArchive/0.1 (personal archive app)`, `Accept: application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5`, таймаут читання 20 с, `responseType=plain`, усі статуси приймаються (статус перевіряється вручну).
- Rate limiter: ключ `feeds` перед кожним запитом (`tryAcquire`); вичерпано → `QuotaExceeded` без мережі.
- HTTP 429: `blockUntil(key, now+5 хв)` і `QuotaExceeded`. 5xx → `NetworkError("HTTP n")`; інший не-200 → `BadResponse("HTTP n")`; транспортна помилка → `NetworkError`.
- Ключі `reddit` і `hackernews` використовуються, але не оголошені в `feedLimits` — бюджет визначається деінде (ризик, див. нижче).

## Крайові випадки, що покриває Dart-тест

- RSS: entity-декодування заголовка (`&amp;` → `&`); опис без тегів (CDATA HTML → текст); RFC 822 дата з зоною `+0200` → UTC.
- RSS: item без `<link>` і `<guid>` пропускається.
- RSS з BOM і leading whitespace; `<description/>` порожній → береться `content:encoded`; `&laquo;…&#33;` декодуються.
- Atom/YouTube: `link rel=alternate`; summary з `media:description`; author з `<author><name>`; ISO-дата.
- Telegram: `<br/>` → перенос; заголовок = перше речення (split по `[.!?]\s`), обрізання 140; порядок — від новішого.
- Telegram: `&amp;` декодується. Пост без тексту пропускається (з коду, не тестом).
- Site: відносний `href` з `&amp;` резолвиться проти сторінки; `rel=stylesheet` ігнорується.
- `looksLikeHtml` false для XML-кореня `<rss>`.
- Merge (news, споживач): нові без дати отримують `now`; якщо та сама URL є зі старою датою — стара дата зберігається; старіші за поріг (тест: 40 днів відкинуто, 2 дні збережено); порядок — за датою спадно.
- Digest (споживач): `[N] title (SourceName)` + summary до 300 символів; refs поза діапазоном відкидаються; порожні секції відкидаються; `entryUrls` = URL використаних записів.
- Summary обрізається до 600 символів (`clip`, з коду).

## Залежності (ID з MAP.md)

- `core` (F0, done): `RateLimiter`/`RateLimit`; `ProviderError`-ієрархія (`providers/llm.dart`) → `packages/providers`.
- `web-search` (F2, done): `JsonWebSearch.plain/clip/decodeEntities/userAgent`, `RedditSearch.parseListing`, `HackerNewsSearch.parseHit`, `WebResult` (title, url, snippet, publishedAt). Уже портовано в `packages/providers/src/web.ts`.
- `vault` (F0, done): тип `Source` (`id, type, handle, name, watch, enabled`).
- `llm` (F0/F1): напряму не використовує; `Digester` через `Llm.generateJson` — порт digest іде в `research` (F2, todo).
- Споживачі: `research` (digest; F2), `ui-news` (F3, `features/news`).

## Що НЕ можна перенести 1:1 і чому

- CORS: у браузері/WebView запити до RSS, Reddit, t.me, Algolia блокуються. Усі виклики — через `HttpClient` (у додатку `tauri-plugin-http`, у CLI і тестах `fetch`); жодного прямого `fetch` з UI.
- User-Agent: Dio ставить його вручну; браузерний `fetch` не дає задати UA. Через `tauri-plugin-http` заголовок має передаватися; перевірити, що Reddit його приймає.
- XML: пакет `xml` (`XmlDocument`, `findElements` за qualified name, `innerText` для CDATA) → у TS потрібен парсер (наприклад `linkedom`, який уже є для `extractPage`, або `fast-xml-parser`). Поведінку `findElements`/`innerText` треба покрити фікстурами.
- Дати: `_date` (ISO через `tryParse`, потім RFC 822 regex з зоною `±hhmm`) — окрема чиста функція з тестами на обидві гілки.
- Telegram: парсинг регулярками по HTML `t.me/s/`; залежить від верстки сторінки, ризик зламу. Тест — на фікстурі.
- Фон: оновлення стрічки запускається з відкритого додатка (`refreshIfStale`); у фоні на Android не працює без WorkManager (див. CONVENTIONS "Фонова робота").

## Ризики

- Ліміти `reddit`/`hackernews` не визначені в `feedLimits` — уточнити джерело бюджету перед портом.
- Поріг "stale" у `NewsNotifier.merge` (між 2 і 40 днями) не виведено з тестів — визначити в межах фічі news (`features/news/news_state.dart`).
- Тести не покривають HTTP-гілки (429, 5xx, subreddit fallback, discoverFeed через мережу) — покрити моком `HttpClient` у TS.
- `FeedEntry.id` (SHA-1) — тестом не зафіксовано; якщо id зберігається в кеші, потрібна окрема фікстура з обчисленим значенням.
