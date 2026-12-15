# finance-cli — звіт

Зроблено:
- `apps/cli/src/finance.ts` — шлях бази (`LIFE_FINANCE_DB` / `finance.sqlite` поруч з `config.json`), `openFinance` (міграції `@study/db` + `finance.setup` один раз), `resolveFinanceNames` (назви рахунків/категорій → id з поясненням помилок), `financeHelp`, `unavailableStore`.
- `apps/cli/src/sqlite.ts` — виконавець `node:sqlite` через `require` (лінивий, з дружньою помилкою і без ExperimentalWarning).
- `apps/cli/src/main.ts` — реєструє `financeCommands`, ctx = Inbox & Messages & FinanceCtx (`LIFE_TZ`), база відкривається лише для `finance` і `proposals apply`, `life help finance` доповнено підказкою.
- Тести: `apps/cli/src/finance.test.ts` (тимчасова база: setup один раз, резолв назв, помилки), сценарій у `cli.test.ts` (tx add з назвами `--yes`, пропозиція без `--yes` → apply, tx list, summary month, account/category list, settings get).
- `AGENTS.md` (Команди), `docs/finance/PLAN.md` (рішення 16), `package.json` + `pnpm-lock.yaml`.

Відхилення від картки: замість `@study/db/node` — власна копія виконавця (причина в notes.md, «Рішення»). `modules/finance` не змінювався, експортів вистачило.

Перевірка: biome, typecheck, vitest (8/8), build — зелені; `dist/life.mjs` вручну: `finance tx add/summary month` працюють, `inbox list` без попереджень.
