# F9 finance-settings-sync — нотатки

## Рішення

- **Фільтр таблиць у `syncOnce`** (`packages/sync/src/filter.ts`, опція `tables`: список або предикат, лише імена з `SYNCED_TABLES`). Без фільтра — старий шлях (`collectOutbox`/`ackOutbox`), тож Study не змінюється. З фільтром outbox читається лише для цих таблиць, підтвердження — за точними `seq` (чужі записи лишаються в черзі), чужі таблиці з відповіді не застосовуються. Причина: рішення 7 PLAN — кожен додаток синхронізує лише свої таблиці; `packages/db` поза scope, тому вибірка outbox і перетворення рядка у формат передачі — у `packages/sync` (як `toWireRow`). Нові залежності `packages/sync`: `drizzle-orm` (вже в монорепо), `@types/node` (dev, для тестів на `node:sqlite`).
- **«Без нагадування»** (питання F7) — `fin_subscription.remind_days_before = -1` (`NO_REMINDER`), без зміни схеми; `reminderAt` тепер повертає `number | null`. Причина: колонка ціла, `NOT NULL DEFAULT 1` — нова колонка/міграція не потрібна. Наслідок: збірка до F9 на іншому пристрої дасть для −1 нагадування на день після списання.
- **Нові ключі `fin_setting`**: `fxSource` (`nbu`/`yahoo`/`manual`), `remindersEnabled`, `remindDaysDefault` (−1…30), `budgetAlerts`. Синхронізуються, як і решта налаштувань. `manual` вимикає лише `ctx.rates` (операції/підписки), не оцінку заощаджень.
- **Адреса конектора** — `local_meta.finance_sync_url` (на кожному пристрої окремо, не синхронізується: курка-яйце). **Ключ** — лише системне сховище (`src-tauri/src/secrets.rs`, копія Workspace: сервіс `app.lifeos.finance`, whitelist `gas.key`); у браузерному демо — пам'ять вкладки. Нова Rust-залежність: `keyring-core` + сховища ОС (як у Workspace).
- **Відновлення з копії не через `createRepository`**: рядок пишеться з тим самим `rev`, що в файлі (і в `sync_outbox`), бо новий rev перекрив би новіші зміни на інших пристроях. Злиття — LWW за rev, як `applyRemote`, але з чергою на відправку. Формат копії — `lifeos-finance-backup` v1, рядки у форматі передачі синхронізації (SQL-імена колонок), разом із м'яко видаленими.
- **Файли в Tauri** — власні команди `export_save`/`import_pick` (`src-tauri/src/files.rs`) поверх `tauri-plugin-dialog` + `tauri-plugin-fs` у Rust; у capabilities для фронтенду немає жодного `dialog:*`/`fs:*`. Причина: мінімальний scope — WebView не може писати/читати довільні шляхи, лише передати вміст і назву; на Android обраний `content://` відкриває plugin-fs.
- **HTTP синхронізації** — той самий `tauri-plugin-http`, scope додано лише `https://script.google.com/macros/s/*` і `https://script.googleusercontent.com/macros/echo*` (редирект відповіді GAS).
- **Нові команди модуля**: `finance.export.csv`, `finance.backup.export`, `finance.backup.import` (mutates), `finance.market.cache.status`, `finance.market.cache.clear` (mutates). Агент отримує їх через `toolDefinitions("finance")`; мутації — пропозиції.
- **Демо-синхронізація** — конектор у пам'яті (`apps/finance/src/platform/demoSync.ts`, ключ `demo-key`), щоб браузерне демо ніколи не писало демо-дані в справжній аркуш.
- `AccountForm` перенесено з `features/savings` у `shared/AccountForm.tsx` (фічі не імпортують одна одну), спільні шматки форм — `shared/form.tsx`.
- CLI `life finance sync` не додано: потрібні ключ/URL у CLI і `apps/cli` поза scope — окрема задача.
- Workspace може перейти на той самий фільтр (`tables: (t) => t.startsWith("ws_")`). Якщо Study і Finance ділять один конектор, Study (без фільтра) затягне `fin_*` рядки у свою базу — нешкідливо, але це дублікат; Study варто згодом теж фільтрувати свої таблиці.

## Перевірити власнику

- Справжня синхронізація через GAS на ПК і телефоні (адреса й `API_KEY`, аркуші `fin_*`, дві сторони) — `БОРГИ.md`, «Finance: синхронізація (F9)».
- Системне сховище ключів: Windows Credential Manager, Android Keystore, Linux Secret Service (без нього — ключ у пам'яті з попередженням).
- Діалоги «Зберегти як» / «Відкрити» на Windows, Linux і Android (SAF), CSV у Excel/LibreOffice з кирилицею — `БОРГИ.md`, «Finance: експорт і відновлення (F9)».
- Рішення: `-1` як «без нагадування», адреса конектора не синхронізується, сенс «Вручну» для курсу, чи потрібна `life finance sync` — `БОРГИ.md`, розділ «Вирішити».
