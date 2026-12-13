# ui-news — новини, джерела, рідер (F3)

Джерело: `app/lib/features/news/{news_screen,sources_screen,reader_screen,news_state}.dart`, `app/lib/pipeline/digest.dart` (частина `research`), тести `app/test/news_test.dart`, фікстури `app/test/fixtures/feeds/`. Ціль: `apps/archive` (екран «Новини» зараз порожній стан) + `modules/inbox/research` (digest) + `packages/providers/src/feeds.ts` (готово).

## Призначення

Стрічка новин з джерел користувача, AI-дайджест за період (4 год / день / тиждень / місяць), читання статті всередині додатка і збереження запису в архів. Новини — кеш, не архів: нічого не потрапляє в `Inbox/` без явної дії «Зберегти».

## Екрани і секції

**1. Новини (`NewsScreen`)**

- Заголовок «News»; дії: «Refresh» (спінер під час читання), «Sources» (відкрити список джерел).
- Рядок стану: `Updated {time}` · `Could not read: {names}` (показуються лише увімкнені джерела з помилкою).
- Чипи періодів: `4 h`, `Day` (типово), `Week`, `Month`. Вибір не зберігається між відкриттями.
- Картка дайджесту «Digest»: мітка `Made {time}`, headline, секції (заголовок UPPERCASE, пункти «•» з посиланнями `[n]`), кнопка «Make a digest» / «Update digest».
- Список записів за днями (`DayHeader` + рядки). Рядок: іконка типу джерела, заголовок (до 3 рядків), опис (до 2), «час назва джерела»; кнопка «Save to archive» і меню `⋮` (`Research this`, `Open`).
- Pull-to-refresh = повне оновлення.

**2. Джерела (`SourcesScreen`)**

- Заголовок «Sources»; пояснення `sourcesHelp`; FAB «Add source».
- Список: перемикач (увімкнено = читається), назва, підпис = помилка джерела (якщо є) або `about`, інакше `handle`. Свайп вліво = видалити.
- Внизу «Popular sources» (пресети, яких ще немає).

**3. Рідер (`ReaderScreen`)**: AppBar з «Save to archive» і «Open in browser»; тіло — текст статті (див. нижче).

## Додавання / редагування / видалення джерела

- Шторка «Add source»: чипи типів у порядку `rss`, `youtube_channel`, `subreddit`, `hackernews`, `tg_channel`. Тип `site` в UI не пропонується (його читає та сама гілка, що `rss`, з пошуком feed у HTML). Поля: `handle` (кнопка «Paste»), «Name (optional)», «What to look for here (optional)». «Add» вимкнена, якщо `handle` порожній (крім `hackernews`, де handle = `front_page`).
- Підказки: rss — `Feed URL, e.g. https://site.com/feed`; youtube — `Channel id (UC…) or feed URL`; subreddit — `Subreddit name, e.g. LocalLLaMA`; telegram — `Public channel name, e.g. durov`.
- Після додавання: `sources/<id>.json` (vault `addSource`), список перечитується, одразу `refresh(only: id)` без очікування.
- Редагування в UI — лише перемикач: `watch` `daily` (увімкнено) / `off` (вимкнено). Ім'я й `about` в UI не редагуються; `updateSource` приймає довільні поля і пише мітки часу в `fields`.
- Видалення: `deleteSource` видаляє файл. Записи кешу цього джерела одразу не чистяться (випадуть за 35 днів); помилки джерела лишаються в кеші, але на екрані новин не показуються (фільтр за `enabled`).
- Пресети (шість): Hacker News (`hackernews|front_page`), The Verge, Ars Technica (`rss`), r/LocalLLaMA (`subreddit`), «Українська правда» (`rss`, `https://www.pravda.com.ua/rss/`), DOU (`rss`, `https://dou.ua/feed/`). Пресет ховається, якщо є джерело з тим самим `type|handle`. Назви пресетів — дані, не ARB.
- ID: `slugify("<type>-<handle>")`, колізії → `-2`, `-3`… (`hackernews|front_page` → `hackernews-front-page`).

## Сховища

| Що                                                                   | Де                                                                                                                               | Синхронізація    |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Джерела                                                              | `Inbox/sources/<id>.json` (schemaVersion 1: id, type, handle, name?, about, access `free`, watch `daily`/`off`, trust 2, fields) | так, через vault |
| Кеш новин (`entries`, `fetchedAt`, `errors` за source id, `digests`) | `news_cache.json` у app-support (поза `Inbox/`)                                                                                  | ні               |
| Дайджест                                                             | поле `digests[]` у тому ж кеші; `entryUrls` зберігаються, щоб `[n]` працювали після очищення                                     | ні               |
| Текст статті                                                         | не зберігається; завантажується при відкритті (autoDispose)                                                                      | ні               |

Запис кешу: `.tmp` + rename (атомарно). Некоректний JSON кешу → порожній стан без падіння. Новий дайджест періоду перезаписує попередній того ж періоду.

## Оновлення (refresh policy)

- Відкриття «Новин»: `refreshIfStale()` — повне оновлення, якщо `fetchedAt` порожній або старший за **30 хв** (UTC).
- Кнопка/pull-to-refresh: повне оновлення. Оновлення з `only` (одне джерело після додавання) не змінює `fetchedAt`.
- Читаються лише джерела з `enabled` (`watch != off`) і типом із `Source.readable` = `rss, site, youtube_channel, subreddit, hackernews, tg_channel`.
- Джерела читаються паралельно; помилка одного не зупиняє інші. Помилка → `errors[sourceId] = message`; успіх → помилка прибирається.
- Одночасно лише одне оновлення (`refreshing` → вихід).
- Ліміти: `feeds` 30/хв, 2000/день (`feedLimits`); reddit і hackernews — свої ключі лімітера. Перевищення → `QuotaExceeded` з `retryAt`, показується як помилка джерела.
- Мережа (`HttpFeedReader`): `rss`/`site` (HTML → `discoverFeed`), `youtube_channel` (channel id → `feeds/videos.xml`), `subreddit` (RSS `top/.rss?t=day`, fallback `top.json?t=day&limit=25`), `hackernews` (Algolia `front_page`, 30), `tg_channel` (`t.me/s/<name>`).

## NewsNotifier.merge (правила злиття)

Вхід: `old` (кеш), `fresh` (нові з усіх джерел), `now` (UTC).

1. Ключ — `url`. Свіжий запис замінює старий повністю (title, summary, author, image, sourceId), але `publishedAt = fresh.publishedAt ?? old.publishedAt ?? now`.
2. Запис без дати в обох місцях отримує `now`.
3. Відкидаються записи з `publishedAt == null` і ті, де `now - publishedAt > 35 днів` (`keep`; рівно 35 днів лишається).
4. Сортування за `publishedAt` спадно; обрізка до **800** (`maxEntries`).

## Дайджест (digest)

**Вхід:** період, мова (`uk`/`en`), записи `within(period, now)` (`now - publishedAt <= span`: 4h / 1d / 7d / 30d; записи без дати не беруть участі), `sourceNames` (id → name).

**Промпт:** перші **80** записів (новіші першими). Блок на запис: `[i] {title} ({назва джерела або порожньо})`; якщо є summary — його перші **300** символів (+ `…`, якщо обрізано), окремим рядком. Разом: `Language: {language}\nPeriod: {period.name}\n\nEntries:\n{блоки}` (період — `hours4` / `day` / `week` / `month`).

**System prompt (дослівно):**

```
You write a news digest for one reader. From the numbered entries:
- group what matters into 2-6 themed sections;
- each point is one or two sentences of substance (what happened and why
  it matters), not a restated headline; merge duplicates from different
  sources into one point and cite all their numbers in refs;
- drop noise: ads, giveaways, low-value chatter, repeats;
- headline: one sentence on the most important thing in this period.
Write in the requested language.
```

**Схема відповіді (Gemini-стиль, типи UPPERCASE):** OBJECT{headline: STRING, sections: ARRAY<OBJECT{title: STRING, points: ARRAY<OBJECT{text: STRING, refs: ARRAY<INTEGER>}>}>}; required: `headline`, `sections`; у секції — `title`, `points`; у пункті — `text`, `refs`.

**Розбір відповіді:** `headline` = trim (порожній допустимий). Секція без рядкового `title` — відкидається. Пункт з порожнім (після trim) `text` — відкидається. `refs`: лише числа `1..N` (N = кількість записів у промпті); нуль, від'ємні, дробові > N, нечислові — відкидаються; `1.0` → 1. Секції без пунктів відкидаються.

**Вихід (`Digest`):** `period`, `generatedAt` (UTC ISO), `headline`, `sections[{title, points[{text, refs}]}]`, `entryUrls` (URL усіх записів, що пішли в промпт, у порядку промпту). `refs` — 1-based індекси в `entryUrls`.

**Помилки:** LLM кидає типізовані `ProviderError`; у UI — snackbar через `aiErrorText`. `digesting` скидається в обох випадках. Записів за період немає → дайджест не створюється (кнопка неактивна).

## Рідер

- Відкриття: `prefersYtDlp(url)` → зовнішній застосунок; інакше — рідер (поки вантажиться або при помилці: title + summary з фіду).
- Текст: `PageFetcher.fetch(url)` (той самий, що `page-fetch`); без збереження. Рядок `## {title}` знімається, якщо дублює заголовок.
- Тіло < 200 символів: беремо `summary` з фіду, якщо він довший; інакше `page.description`; інакше тіло (фіди часто багатші, напр. Telegram).
- Шапка: заголовок; мета `siteName · author · дата`; зображення (помилка → без зображення); markdown-тіло; кнопка-посилання з хостом без `www.`.
- Помилка: fallback + `readerFailed` + «Open in browser».

## Збереження в архів (save-to-inbox)

- З рядка новин: текст = `title`, `summary` (якщо є), `url` через `\n\n`; `note` = `From {name}` (або пусто, якщо джерела немає). Після успіху кнопка стає неактивною (білий «check», `_saved` лише в пам'яті сесії); snackbar «Saved to archive». Перевірки дублів немає.
- З рідера: текст = лише `url`, `note` = `From {name}`. Результат `Duplicate` → «Already in the archive», інакше «Saved to archive».
- TS: одна команда `inbox.add` (`modules/inbox`) з `text`/`note`. Розбіжність (рядок із summary vs рідер лише URL) — зберегти як є або уніфікувати (рішення власника).
- «Research this» (меню рядка) передає `title` у пошук (`mode: research`) — інтеграція з `ui-search`, сама фіча не імпортує її.

## Точні англійські рядки (ARB, `en`)

News · Refresh · Sources · Updated {time} · Could not read: {names} · 4 h · Day · Week · Month · Digest · Make a digest · Update digest · Made {time} · Reading {count} entries… · An AI summary of this period: themes, what matters, without repeats and noise. · Nothing new in this period. Pick a longer one or refresh. · Your news, without the noise · Add sources: sites with RSS, YouTube channels, subreddits, Hacker News, public Telegram channels. Make an AI digest for 4 hours, a day, a week or a month, and save what matters to the archive. · Add source · Popular sources · Site (RSS) · YouTube channel · Subreddit · Hacker News · Telegram channel · Feed URL, e.g. https://site.com/feed · Channel id (UC…) or feed URL · Subreddit name, e.g. LocalLLaMA · Public channel name, e.g. durov · Name (optional) · What to look for here (optional) · Add · Paste · Save to archive · Saved to archive · Already in the archive · Research this · Open · From {name} · Open in browser · Could not load the article. Shown is what the feed gave · Sources are kept in the archive folder (sources/) and sync with it. Turned-off sources stay but are not read.

## Стани

- **loading**: порожній `SizedBox` до першого значення джерел і кешу.
- **empty (джерел немає)**: «Your news, without the noise» + пояснення + пресети.
- **empty (за період)**: «Nothing new in this period…»; кнопка дайджесту неактивна.
- **digesting**: картка показує `Reading {count} entries…`; «Make» неактивна.
- **refreshing**: спінер на Refresh; pull-to-refresh індикатор.
- **error джерела**: підпис у рядку стану; у списку джерел — текст помилки замість handle.
- **offline**: мережеві помилки (`NetworkError`) як помилки джерел; кеш лишається видимим.
- **reader loading / error**: див. Рідер.

## Залежності

- `feeds` (готово): `packages/providers/src/feeds.ts` — `FeedEntry`, `FeedReader`, `feedLimits`, `feedEntryId`, `feedEntryToJson`/`feedEntryFromJson`, `parseFeedDate`, `parseXmlFeed`, `looksLikeHtml`, `discoverFeed`, `parseTelegram`, `HttpFeedReader`.
- `vault` (готово): `packages/vault/src/source.ts` — клас `Source` (`id`, `type`, `handle`, `about`, `watch`, `enabled`, `name`); CRUD джерел — методи Vault (`listSources`, `addSource`, `updateSource`, `deleteSource`).
- `llm` (`packages/providers/llm`) — дайджест через `generateJson({system, prompt, schema})`.
- `page-fetch` — читання статті в рідері.
- `pipeline` / `inbox.add` — збереження запису.
- `research` — digest (MAP F2 `research`, статус impl).
- `ui-search` — «Research this» (лише виклик маршруту/команди).

## Що НЕ можна перенести 1:1

- **Кеш новин**: `getApplicationSupportDirectory` → app-private каталог через `platform/fs` (Tauri); не в `Inbox/`, не синхронізується. У браузері (mock) — localStorage або IndexedDB.
- **Мережа**: `dio` → `HttpClient` з `tauri-plugin-http`. Браузер не дасть CORS до RSS/Reddit/HN/t.me, тож у `pnpm dev:web` лише fixtures.
- **`url_launcher`** → Tauri opener (зовнішній браузер); буфер обміну — `navigator.clipboard` (потрібен жест користувача).
- **`SelectionArea`** → CSS `user-select: text` на тілі рідера; `Image.network` → `<img referrerpolicy="no-referrer">`; HTML статті — через DOMPurify.
- **`Dismissible` (свайп)** → кнопка «Delete» з підтвердженням (touch-еквівалент, правило «кожен жест має кнопку»).
- **`ChoiceChip` / `ModalBottomSheet`** → `Sheet` з `ScreenShell` (compact — bottom sheet, expanded — колонка).
- **Ліміти** `RateLimiter` з `core` переносяться як є; на Android ліміт — per-app.
- **Ідентичність ID**: Dart `FeedEntry.id` = sha1(url)[0..16]; TS `feedEntryId` має збігатися (не перевірено в цій карті).
- **Розбіжність збереження з новин і з рідера** — не виправляю мовчки, потрібне рішення.
