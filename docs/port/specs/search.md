# search — локальний пошук (F2)

Джерело: `legacy/share-archive/app/lib/features/search/local_search.dart` (110 рядків, чиста in-memory логіка). Тести: `app/test/local_search_test.dart`. Ціль: `modules/inbox/search`. Залежить від: `vault` (типи `ItemEntry`, `Item`, `MediaFile`).

## Призначення

Знайти записи інбоксу за словами запиту (режим «Знайти») і витягти найкращі абзаци під питання (режим «Запитати», light BM25).

## Публічний API

Вхід у всіх функціях — `ItemEntry[]` із vault (`item`, `text` = raw.txt, `fetched` = content.md, `transcript` = VTT як текст). Немає I/O, немає виключень; порожній ввід дає порожній результат.

- `tokenize(s: string): string[]`: lowercase; слова з 2+ символів у класі `[\p{L}\p{N}']` (Latin і кирилиця). Однолітерні токени відкидаються.
- `findItems(entries, query): ItemEntry[]`: query ділиться по `\s+`, порожні відкидаються. Повертає записи, де КОЖНЕ слово є підрядком `haystack`. Порядок = порядок вхідного масиву (коментар у Dart «newest first» не реалізовано тут; сортування — у викликаючого).
- `passagesFor(entries, question, limit = 6): Passage[]`: токени запиту мінус стоп-слова (en + uk). Порожній набір термів → `[]`. IDF по записах: `idf = 1 + N/df`, `df = 0 → 0`. По одному `Passage` на запис (найкращий абзац), сортування за score спадно, обрізка до `limit`.
- `Passage { entry: ItemEntry, text: string, score: number }`.
- Внутрішнє: `_haystack(e)` = `[title, fullText, userNote, url, aiSummary, tags.join(' '), keyPoints.join(' '), media names].join('\n').toLowerCase()`; `_clip(s, 420)`.

## Стан і побічні ефекти

Немає. Чисті функції над переданим масивом. Жодних записів у vault, мережі чи нативних викликів. Стоп-список — константа.

## Алгоритм passagesFor (для точного порту)

1. Абзаци = `[title?, ...fullText.split(/\n\s*\n/), userNote?]`, trim, порожні відкинути.
2. Для абзацу: `score = Σ idf[t]` за термами, що є підрядком абзацу (lowercase). Score 0 → абзац пропускається.
3. `score /= 1 + len(para)/1200`. Найкращий абзац — перший із найбільшим score (строге `>`).
4. Якщо `len(para) < 160` і є наступний абзац → текст `para + "\n" + next` (один перенос рядка).
5. `_clip(text, 420)`: якщо довше — `substring(0,420).trimRight() + "…"`.

## Крайові випадки з тестів (по одному рядку)

- `findItems`: регістронезалежність («BLIND bid» → a).
- `findItems`: кирилиця («аукціон» → c, без латиниці).
- `findItems`: збіг по `userNote` («раунду» → c).
- `findItems`: запит із пробілів → `[]`.
- `passagesFor`: один абзац на запис; текст = найкращий абзац («What did I save about beets?» → b, «Beets, cabbage, potatoes.»).
- `passagesFor`: короткий заголовок склеюється з наступним абзацом («recipe borscht» → текст містить «Beets»).
- `passagesFor`: українське питання з стоп-словами «що/я/про/для» → перший результат c.
- `passagesFor`: запит лише зі стоп-словами («what is it?») → `[]`.

Додаткові (виведені вручну, не з тестів): ранжування за рідкістю й довжиною абзацу («beets auction» → b, потім a); `limit`; `_clip` (не покрито тестами, фікстури немає).

## Залежності

- `vault` — `ItemEntry` (поля `item`, `text`, `fetched`, `transcript`, похідні `fullText`, `title`), `Item` (`id`, `title`/`aiTitle`, `userNote`, `url`, `aiSummary`, `tags`, `keyPoints`, `media[].name`), `MediaFile.name` (basename).
- Для UI (`features/search/search_screen.dart`) — не порт тут; вона викликає `findItems` і `passagesFor`, а також `ResearchView` (F2 research, окрема фіча).

## Що НЕ можна перенести 1:1 і чому

- **Порядок «newest first».** Dart-коментар обіцяє його, але `findItems` порядок не змінює. У TS-порту або зафіксувати контракт «порядок входу», або сортувати в команді `inbox.search`. Рішення треба записати.
- **Два різні хешо-простори.** `findItems` і IDF рахують по `_haystack` (включає url, aiSummary, tags, keyPoints, назви медіа), а passage-score рахує лише по абзацах `title/fullText/userNote`. Запис може потрапити в IDF-знаменник без жодного абзацу-кандидата. Це поведінка Dart; порт має або відтворити її, або свідомо змінити (тоді оновити фікстури).
- **Підрядковий збіг, не словниковий.** «bid» знаходить «bidding»; «раунд» не знаходить «раунду» (немає стемінгу). Так само `findItems` не токенізує: «lot.» ≠ «lot» за словом. Зберегти для паритету; покращення (FTS5, стемінг) — у M1-09 / M4, не тут.
- **Порядок Unicode.** Dart `RegExp(unicode: true)` з `\p{L}` ≡ JS `/[\p{L}\p{N}']/gu`. `split(/\s+/)` у JS ширший за Dart `\s` для деяких Unicode-пробілів — для паритету використати `/[ \t\n\r\f\v]+/`, якщо потрібна точна відповідність.
- **Заміна на FTS5/вектори.** Файл сам себе позначає як заглушку до FTS5 + vector index. Фікстури описують поточну семантику, не майбутню; після переходу на FTS5 фікстури залишаються як контракт «слова всі є», але ранжування зміниться.
- **Клітинка `_clip`** рахує UTF-16 одиниці (Dart і JS однаково), тож паритет є, але обрізка може розрізати сурогатну пару — так само в обох.

## Посилання

- Фікстури: `/home/user/Pitch/docs/port/fixtures/search.json` (21 кейс: 8 з Dart-тестів, 13 виведені вручну, не виконані в Dart).
- Перевірка паритету: прогнати фікстури через `modules/inbox/search` після порту; розбіжності з `origin: derived` спершу звірити з Dart-збіркою.
