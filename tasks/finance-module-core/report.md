# Звіт: finance-module-core

## Що зроблено

- Новий пакет `modules/finance` (`@study/finance-module`) за зразком `modules/messages`: `financeCommands` (16 команд) — `finance.setup`, `finance.tx.add|list|get|update|delete`, `finance.account.add|list|update|archive`, `finance.category.list|add|update`, `finance.settings.get|set`, `finance.summary.month`.
- `money.ts`: таблиця експонент (ISO 4217 + крипта 8), `parseAmount` (`1 234,56`, `1234.56`, `1,234.56`, `1.234,56`, NBSP, знак, символ валюти) на BigInt, `minorToDecimal`, `formatMoney` через `Intl.NumberFormat` (uk-UA, `signDisplay`, `trimZeroFraction`), `convertMinor` з курсом-рядком і банківським округленням.
- `FinanceCtx { store, now(), rates?, timeZone? }`; `local_date` — у поясі `timeZone` (тести — `Europe/Kyiv`).
- Усі записи — через `createRepository` (rev, `sync_outbox`, м'яке видалення); агрегати (`summary.month`, баланси рахунків) — Drizzle-запити.
- `tx.add`: валюта з рахунку, знімок `fx_rate` + `base_amount_minor`; без курсу для небазової валюти — помилка з вимогою `fxRate`; перевірка kind категорії; перекази з `toAccountId`/`toAmount`, без категорії, поза сумами витрат/доходів.
- `tx.list`: фільтри kind/month/from-to/account/category/tag/q/limit, групи днів з підсумками в базовій валюті, від новіших.
- `summary.month`: витрати, доходи, різниця, кількість, порівняння з попереднім місяцем до того самого дня (обрізання до довжини місяця), `pct` з одним знаком.
- `setup` ідемпотентний: базова валюта UAH, 10 + 5 типових категорій (іконка, `colorSlot` 1–8), рахунок «Картка» і `defaultAccountId`.
- Після рев'ю: `fxRate` ≠ 1 для базової валюти відхиляється; дата без зсуву читається в `ctx.timeZone`, лише дата — дослівно як `local_date`; правка операцій на архівованих рахунку/категорії дозволена (заборонено лише додавати/переносити туди); setup з детермінованими UUIDv5 і без воскресіння видалених; `-₴125`; `pct` на BigInt + `pctBp`; унікальні імена категорій без регістру.
- 70 тестів (`money.test.ts`, `commands.test.ts`) на `@study/db/node` з міграціями; рішення — у `notes.md` і пункт 11 у `docs/finance/PLAN.md`.

## Відхилення від картки

- Кореневий `vitest.config.ts` не змінено: `modules/*` уже в `projects`, проєкт `finance` підхоплюється (`pnpm vitest run --project finance`).
- Замість «tz-aware formatter» у контексті — поле `timeZone` (IANA-рядок); форматер будується всередині.

## Що не зроблено / ризики

- Злиття типових рядків після синку двох пристроїв перевірене лише на рівні id (див. «Перевірити власнику» в `notes.md`).
- Валюта операції завжди дорівнює валюті рахунку — витрата в USD з гривневої картки записується в UAH (так і списує банк).

## Як перевірити вручну

`pnpm exec biome check modules/finance && pnpm --filter @study/finance-module typecheck && (cd modules/finance && pnpm vitest run)`

## Питання до оркестратора

немає
