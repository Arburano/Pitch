# finance-cli — нотатки

## Рішення

- **Власний SQLite-виконавець у CLI (`apps/cli/src/sqlite.ts`) замість `@study/db/node`.** У `@study/db/node` стоїть статичний `import { DatabaseSync } from "node:sqlite"`; esbuild підіймає його на верх `dist/life.mjs` навіть за динамічного `import()`. Наслідки: на Node без `node:sqlite` падала б кожна команда `life` (і `inbox`), а на Node 22 кожна друкувала б ExperimentalWarning. Тому `node:sqlite` вантажиться через `createRequire` лише при відкритті бази Finance, і з `SqliteUnavailableError` → зрозуміле повідомлення. Логіка — копія `createNodeExecutor` (+ `busy_timeout = 5000`). Пропозиція на потім: у `packages/db` дати фабрику, що приймає `DatabaseSync` ззовні, і прибрати копію.
- **База відкривається лише для `life finance …` і `life proposals apply`.** Інші команди не створюють `finance.sqlite`. `Registry` копіює ctx (`{ ...ctx }`), тож без бази `ctx.store` — Proxy, що кидає помилку при першому зверненні.
- **`finance.setup` один раз** — маркер `local_meta.finance_cli_setup`; повторне відкриття не повертає видалені користувачем типові рядки.
- **Назви → id у шарі CLI** (`resolveFinanceNames`): `--account`, `--to-account`, `--category` → `--account-id`, `--to-account-id`, `--category-id` до `runCli`, тож пропозиції агента зберігають id. Збіг: точний id, далі назва без регістру; категорія — в межах `--kind` (у `tx add` типово expense); кілька збігів → перевага неархівним, інакше помилка з переліком і id; невідома назва → перелік варіантів. Код виходу 2.
- **Пропозиції Finance** лежать у тому самому `Inbox/proposals/` (файлове сховище CLI). Застосовуються на ПК через `life proposals apply`; UI Finance їх поки не показує (рішення 9 у PLAN).
- Пояс для `local_date`: пояс пристрою, або `LIFE_TZ`.
- Нова залежність `@study/cli` → `@study/finance-module` (workspace), lockfile оновлено.

## Перевірити власнику

- `life finance …` на Windows (шлях `%APPDATA%\lifeos\finance.sqlite`) і зі зібраним `dist/life.mjs` у PATH.
- Повідомлення для старого Node (< 22.13 без `node:sqlite`) тут не перевірено: у середовищі є лише Node 22.23.
- Синхронізація бази CLI через GAS (рішення 6) у цій задачі не підключена — немає команди sync у CLI.
