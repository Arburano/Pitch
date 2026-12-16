# Звіт: sport-plan-import

## Що зроблено

- `modules/sport/src/logic/planFormat.ts` — zod-дзеркало `docs/sport/sport-plan.schema.json` (lifeos.sport-plan v1, strict-обʼєкти, oneOf reps/durationSec, not rir+rpe).
- `logic/planJson.ts` — пошук JSON у відповіді (```json → ``` → збалансовані `{}` → обрізаний ```json) і строгий парсер з JSON-шляхом, рядком і стовпцем (кінцеві коми й коментарі — помилки).
- `logic/planFixes.ts` — безпечні автовиправлення: рядок-число, рядок-діапазон «8-10»/«8–10»/«8 to 10», RPE → RIR, округлення RIR, номер тижня / тижні з `lengthWeeks`, поля `ord`/`order`, ключ дня з назви, мала літера суперсету; «розумні» лапки — у `planCheck`.
- `logic/planCheck.ts` — повна перевірка тексту: помилки/попередження з JSON-шляхами uk/en, семантика понад схему, текст «Помилки для ШІ» як у документі.
- `logic/nameMatch.ts` — зіставлення назв: точний збіг (en/uk/синоніми) → нормалізований (BB/DB, однина, дефіси, порядок слів) 0,95 → триграми en/uk зі штрафом за обладнання; `exact`/`auto`/`choose`/`create`.
- `logic/planConvert.ts`, `logic/planTemplate.ts`, `logic/planTemplateText.ts` — план → чернетка `createPlan` (грами), перегляд; шаблон v1 uk (дослівно з документа) і en.
- `src/planImport.ts` — команди `sport.plan.template`, `sport.plan.import.validate`, `sport.plan.import`, `sport.plan.starter.list`, `sport.plan.starter.create` (мутації від агента — пропозиції, `source: agent`); зареєстровані в `sportCommands`.
- `data/starters/{full-body,upper-lower,push-pull-legs,5x5}.json` — 4 стартові плани з власним змістом.
- Тести: `src/logic/planImport.test.ts` (44: схема ↔ zod на прикладі й 22 зламаних варіантах через мінімальний валідатор JSON Schema, парсер, автовиправлення, брудні відповіді, назви, шаблон = документ), `src/planImport.test.ts` (13: команди, пропозиції агента, стартові).
- Документи: `docs/sport/plan-template.md` (вхід команди, англійський шаблон, як читається відповідь, стартові плани), `docs/sport/PLAN.md` («Реалізовано в S4»). Рішення й що перевірити власнику — `tasks/sport-plan-import/notes.md`.

## Відхилення від картки

- Вхід шаблону: окрім полів картки — `includeLagging` і `weekdays?` (є в документі).
- Автовиправлення застосовуються одразу й повертаються списком (документ раніше казав «після натискання»); документ оновлено.
- Схему JSON не змінено — правки не знадобились.

## Що не зроблено / ризики

- Перевірку на реальних відповідях ChatGPT/Gemini/Claude зробити тут не можна — у `notes.md`.
- `pnpm lint` падає через файли паралельної задачі (`apps/sport/**`) і `packages/ui/src/styles/tokens.css` — не мої; `biome check modules/sport docs/sport` чистий.
- Свої вправи з імпорту створюються з порожніми мʼязами, якщо `mapping` їх не задав.

## Як перевірити вручну

`pnpm --filter @study/sport-module test`; або в тесті/CLI: `sport.plan.template {}` → вставити markdown у чат → відповідь у `sport.plan.import.validate { text }` → `sport.plan.import { text, mapping, activate: true }`.

## Питання до оркестратора

- Формат `mapping` (ключ / "create" / { create }) і поведінка `choose` без вибору (помилка) — підтвердити для S6/S9.
