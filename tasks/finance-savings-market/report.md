# Звіт: finance-savings-market

## Що зроблено

- `modules/finance/src/market/`: інтерфейс `MarketData` (quote / history / fxRate, кожен результат має `asOf` і `source`, нічого не кидає), провайдери НБУ (курс гривні, крос-курси через UAH), Yahoo chart (котирування, історія, запасний курс; GBp → GBP) і CoinGecko (крипта), розбір zod. `createMarketData` дає кеш на календарний день у `fin_market_cache`: один запит на символ на день, `force` не частіше ніж раз на 60 с, пауза 15 хв після збою, без мережі повертає останнє значення з кешу з `stale`. Є ще `ratesFromMarket` для `ctx.rates` і записані відповіді в `market/fixtures/`.
- `decimal.ts`: точне множення кількість × ціна × курс на BigInt з одним банківським округленням, ділення, зміна в bp.
- Команди: `finance.holding.add|update|list|delete|buy` (buy додає до позиції й може записати переказ з іншого рахунку), `finance.savings.overview` (сума в базовій валюті, зміна за місяць, серія для 1м/3м/6м/1р, групи брокер / депозити / крипта / вільні кошти, штамп ринку), `finance.networth`, `finance.market.quote|history|fx|refresh`. Чистий капітал в `analytics.summary` тепер включає позиції за ринковою ціною (`holdingsMinor`).
- `packages/db/src/marketCache.ts`: `read/write/listMarketCache` для локальної таблиці (поза репозиторієм і outbox), з тестом.
- `apps/finance`: екран **Заощадження** `#/savings` за макетом (підсумок, графік із чипами, Поповнити / Вивести / Купити / Оновити, рядок «Дані на … · джерело · кеш на день», смужки офлайн і «провайдер недоступний», три секції). Є pull-to-refresh і кнопка «Оновити», три layout-и та стани loading / empty / offline / error. Шторки: деталі позиції (графік ціни, історія, зміна, видалення), Поповнити/Вивести (переказ), Купити, новий рахунок або депозит. На Огляді — плитка «Заощадження»; у рейці й сайдбарі — пункт після Підписок, нижня панель телефону лишається з 4 пунктів.
- Платформа: `FinancePlatform.http`. У Tauri — `platform/http.ts` поверх `@tauri-apps/plugin-http` зі своїм User-Agent і таймаутом. У браузері — `platform/mockMarket.ts`: детерміновані фікстури у форматі провайдерів, мережі немає. У `boot` створюється ринок, `ctx.rates` береться з нього, тож у Tauri працює конвертація валют для операцій і підписок у USD.
- `src-tauri`: `tauri-plugin-http = "2"`, `.plugin(tauri_plugin_http::init())`. Capability `http:default` дозволяє лише три хости, для кожного в описі сказано, навіщо він.
- Демо: брокер у USD із 5 позиціями (VOO, AAPL, MSFT, VXUS, BND), два гривневі депозити, крипто-гаманець (BTC, ETH). Окремий маркер, щоб старі демо-бази теж отримали ці дані.
- uk + en; тести: `market.test.ts` (14), `savings.test.ts` (9), `marketCache.test.ts`, у застосунку — `http`, `mockMarket`, `savingsForm`, `route`.
- Документи: ARCHITECTURE §4 (`fin_market_cache`, `fin_holding`), PLAN (рядок «Ринок», рішення 19), SCREENS (навігація, «Стан реалізації (F8)»), БОРГИ.md (перевірка мережі на пристрої, вибір джерел). Рішення й «Перевірити власнику» — у `tasks/finance-savings-market/notes.md`.

## Відхилення від картки

- Міграції немає: усі потрібні таблиці й поля вже були з 0004. Каталогу `packages/db/drizzle/` немає, міграції лежать у `packages/db/migrations/`, але змінювати їх не знадобилося.
- Купівля не пише окрему операцію. «Вільні кошти» брокера рахуються як баланс мінус собівартість позицій, а `buy` за потреби записує лише переказ-поповнення. Нового `kind` у `fin_tx` немає (notes, рішення 5).
- «Ще» з макета замінено на «Оновити».
- `MarketData.quote/history` мають необов'язковий параметр `asset` (security/crypto): тикер `BTC` на Yahoo означає інший цінний папір, тому крипту треба маршрутизувати окремо.

## Що не зроблено / ризики

- Справжню мережу в Tauri не перевірено. Yahoo — неофіційний API, CoinGecko free може відповідати 429 (для крипти є запасний Yahoo). Фікстури записані з живих відповідей 15 груд 2026.
- CLI `life finance` ринку не має: `apps/cli` поза scope, тому там позиції оцінюються за собівартістю, а `market.*` повертає `unsupported`.
- Серія вартості рахується з поточного складу портфеля за минулими цінами і за сьогоднішнім курсом, бо журналу купівель немає. Окремої команди продажу немає.
- APK не збирався; pull-to-refresh жестом перевірено лише логікою, бо Playwright натискає кнопку.

## Як перевірити вручну

- `pnpm --filter @study/finance build && pnpm --filter @study/finance preview --port 4440`, далі http://localhost:4440/#/savings (демо засіється заощадженнями).
- `NODE_PATH=/opt/node-tools/node_modules BASE_URL=http://localhost:4440 OUT=artifacts/finance node apps/finance/e2e/screens.mjs` пише `artifacts/finance/savings*.png`: маршрут у 3 в'юпортах uk/en, сценарій «деталі VOO → Поповнити Депозит Mono на 5 000 (рядок стає 155 000 ₴) → Купити → Оновити», «no console errors». `ONLY=savings,savings-flow` запускає лише цей екран.
- Перевірки: перевірка з картки — PASS; `pnpm lint` — 0; `pnpm test` — 126 файлів, 1271 тест; `cargo clippy --manifest-path apps/finance/src-tauri/Cargo.toml -- -D warnings` — 0.

## Питання до оркестратора

- Чи влаштовує модель «вільні кошти = баланс − собівартість» замість окремого типу операції «Інвестиції»? Питання продубльовано в БОРГИ.md («Вирішити»).
