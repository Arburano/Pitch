# research — research, fact-check, digest, evidence

Джерело: `app/lib/pipeline/research.dart`, `fact_check.dart`, `digest.dart`, `evidence.dart` (Share-Archive, Flutter). Тести: `app/test/research_test.dart`, блок digest у `app/test/news_test.dart`. Ціль: `modules/inbox/research` (TS). Фікстури: `docs/port/fixtures/research.json`.

## Призначення

Знайти у вільних публічних джерелах те, чого бракує архіву за питанням («Дошук»), перевірити твердження (fact-check), скласти AI-дайджест новин за період; нічого не зберігає сам, крім повернення результату викликачу.

## Публічний API (TS)

- `evidence.ts`
  - `gatherEvidence(searches: WebSearch[], queries: SearchQuery[], opts?: {perQuery=3, max=18}) → Promise<WebResult[]>`. `SearchQuery = {query, language}`. Запити × провайдери паралельно; round-robin за позицією, дедуп за URL, пропуск порожніх заголовків.
  - `sourcesBlock(sources) → string` — блок `[n] Title (source, url)\nsnippet\n\n`.
  - `refsIn(v: unknown, length: number) → number[]` — лише цілі 1..length.
  - `queriesIn(v: unknown, max=3) → SearchQuery[]` — мова в нижній регістр, дефолт `en`, порожні запити відкидаються.
- `research.ts`: `class Researcher({llm, searches})`.
  - `run(question, archive: ItemEntry[], onStage?) → ResearchResult {question, known, findings: Finding[{text, sources, archive}], gaps, sources, archive}`. Стадії `planning | searching | writing`.
  - `static archiveBlock(archive) → string` (`[A1] title — summary`).
- `fact-check.ts`: `class FactChecker({llm, searches, clock?})`.
  - `check(text, onStage?) → FactCheckReport {checkedAt, model, summary, claims: ClaimCheck[], sources: WebResult[]}`. Стадії `claims | searching | judging`. `maxClaims = 5`.
  - `ClaimCheck {claim, verdict: supported|contradicted|mixed|unverified, explanation, basis: sources|modelKnowledge, sources: number[]}`; `fromJson`/`toJson`.
  - `FactCheckReport.fromJson`/`toJson` (`schemaVersion: 1`, `checkedAt` UTC ISO).
- `digest.ts`: `class Digester(llm)`.
  - `run(entries: FeedEntry[], period, {sourceNames, language, clock?}) → Digest {period, generatedAt, headline, sections: {title, points: {text, refs}[]}[], entryUrls}`. `maxEntries = 80`.
  - `DigestPeriod`: `hours4` (4 год), `day`, `week`, `month` (30 днів); `fromJson`/`toJson`.

Вхід від LLM: `llm.generateJson({system, prompt, schema}) → Record<string, unknown>`. Відповідь не валідується строго: сміттєві елементи мовчки відкидаються (див. крайові випадки). Схеми — JSON Schema у форматі Gemini (`type: 'OBJECT'`).

## Помилки

- `ProviderError` з `llm.generateJson` (MissingKey, InvalidKey, QuotaExceeded{retryAt}, NetworkError, ContentBlocked, BadResponse, DownloadFailed) — поширюються без змін; `research`/`check`/`run` падають.
- `gatherEvidence`: `ProviderError` одного провайдера ловиться і пропускається; якщо **всі** результати — `NetworkError`, кидається `NetworkError('No connection to search sources')`. Інші винятки (не ProviderError) поширюються і валять весь пошук.
- Порожній набір пошукових результатів без помилок — не помилка (повертає `[]`).

## Стан і побічні ефекти

- Самі research/digest/evidence нічого не пишуть у vault і не тримають стану між викликами.
- `FactCheckReport` призначений для `factcheck.json` поруч з `item.json` — запис робить `vault`, не цей модуль.
- `Digest` призначений для кешу новин (екран `ui-news`); кеш веде UI/vault, не цей модуль.
- Мережа: лише через `llm` і `WebSearch` (rate limit — у провайдерах). Час — через `clock` (інжектується в тестах); `generatedAt`/`checkedAt` — UTC.

## Крайові випадки (з тестів і коду)

1. Research: план без `queries` → один запит = питання, мова `en`.
2. Research: мова запиту `EN` нормалізується до `en`; `uk` лишається.
3. Research: джерел немає → ранній вихід без другого LLM-виклику; `gaps` беруться з плану, `known = ""`.
4. Research: `findings` з порожнім `text` (після trim) відкидаються; `sources`/`archive` фільтруються за діапазоном (`9` у списку з 1 джерела — відкидається).
5. Research: `archiveBlock` порожнього архіву → `(nothing yet)`; `aiSummary` має пріоритет над `preview`; опис >500 символів обрізається + `…`.
6. Research: промпт 1 містить `[A1] Title a — Summary a`; промпт 2 містить `[1] About blind auction` (порядок викликів пошуку: запит × провайдер).
7. Fact-check: порожній текст тверджень → один LLM-виклик, `claims = []`, `summary = ""`.
8. Fact-check: >5 тверджень → лишаються перші 5 (пошук і суддя бачать 5).
9. Fact-check: текст обрізається до 12000 символів у промпті.
10. Fact-check: вердикт без жодного джерела (`sources` порожній) → `basis = modelKnowledge`, навіть якщо модель сказала `sources`.
11. Fact-check: `unverified` завжди `basis = sources`; невідомий `verdict` → `unverified`; твердження, яке модель пропустила, → `unverified` з порожнім поясненням.
12. Fact-check: однаковий запит двічі → джерело з'являється один раз (дедуп за URL).
13. Fact-check: жодного джерела знайдено → промпт судді містить `(none found)`.
14. Evidence: round-robin і дедуп: `[A1, B1, A2, Q2new]` для заданих відповідей (A1-дубль відкинуто).
15. Evidence: `max` обмежує вихід; `max=2` → 2 результати.
16. Evidence: провайдер з `ProviderError` пропускається, решта працює; всі `NetworkError` → кидається `NetworkError`; один `NetworkError` із двох — не фатальний.
17. Digest: посилання `refs` поза `[1..len(used)]` відкидаються (`[1,2,7]` при 2 записах → `[1,2]`).
18. Digest: записи понад 80 не потрапляють ні в промпт, ні в `entryUrls`.
19. Digest: опис записа >300 символів обрізається + `…`.
20. Digest: секції з нерядковим `title`, не-мапи, секції без пунктів, пункти з порожнім текстом — відкидаються.
21. Digest: `toJson` → `fromJson` без втрат; `period` серіалізується як ім'я enum (`day`).
22. `ClaimCheck.fromJson`: `verdict` невідомий → `unverified`; `basis` ≠ `modelKnowledge` → `sources`; відсутні поля → дефолти.

## Залежності

- `llm` (F2, `packages/providers/llm`) — `generateJson`, `model`.
- `web-search` (F2, `packages/providers/web`) — інтерфейс `WebSearch` (`id`, `search(query, {limit, language})`), `WebResult` з полями `title, url, source, snippet`. У TS-порті основний провайдер — Keenable (`web-keenable`), далі Wikipedia / Hacker News / Reddit через `searchAll`.
- `vault` (F0) — `ItemEntry`/`Item` (`title`, `aiSummary`, `preview`, `url`), запис `factcheck.json`.
- `feeds` (F2, `todo`) — тип `FeedEntry` для `Digester`. У MAP.md це не вказано як залежність `research`; треба додати або винести `Digester` до `ui-news`.
- `core` — UTC/clock.

## Що НЕ можна перенести 1:1 і чому

- **Системні промпти** згадують «Wikipedia, Hacker News and Reddit»; у TS основний пошук — Keenable. Текст промптів переписати. Parity-тест перевіряє структуру й підрядки даних (`[A1]`, `[1] About …`, `Language: uk`), а не дослівний системний промпт.
- **Мова пошуку** (`language`): у Dart Wikipedia використовує її для вибору розділу. Чи Keenable приймає мову, не перевірено (`web.ts` не читався в цій задачі). Ризик: `language` може ігноруватися, тоді поле `language` у плані моделі втрачає сенс для Keenable (лишається для Wikipedia).
- **Схеми**: `type: 'OBJECT'` / `'ARRAY'` — формат Gemini `responseSchema`. У TS тримати провайдеро-незалежну JSON Schema або zod і мапити в `packages/providers/llm`.
- **Gemini free tier без Google Search** — звідси `modelKnowledge` як чесна позначка; порт зберігає правило, не намагається «знайти» джерела через LLM.
- **Строга типізація відповідей**: Dart робить `as`-касти і мовчки ігнорує сміття. У TS використати м'який парсер (zod `safeParse` + відкидання елементів), щоб поведінка збігалася з Dart (кейси 4, 17, 20, 22).
- **Довжини**: обрізання за довжиною рядка (UTF-16) — однакова семантика в Dart і JS; `…` — U+2026.
- **Не перенесено з Flutter**: соціальний пошук (Trawl) — поза портом; `Random`/`DateTime.now()` замінюються на `clock`.
- **Digest** використовує `FeedEntry` з RSS-рідера, який у порті ще не готовий (`feeds` — todo). Digester можна перенести першим, тримаючи тип як інтерфейс.
