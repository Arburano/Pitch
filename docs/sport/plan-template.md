# Sport — шаблон плану для ШІ

Сценарій «Шаблон для ШІ» (екрани 10–15 у `docs/sport/SCREENS.md`): Sport збирає **один markdown-файл** — інструкції, контекст користувача й строгий JSON-формат, — користувач вставляє його в будь-який чат (ChatGPT, Gemini, Claude, локальна модель) і повертає відповідь назад в «Імпорт». Без ключів API, без інструментів моделі, без сервера. Агент Workspace робить те саме командами: `sport.plan.template` → пише JSON сам → `sport.plan.import` (пропозиція, користувач підтверджує).

- Формат відповіді — JSON Schema [`sport-plan.schema.json`](sport-plan.schema.json) (`format: "lifeos.sport-plan"`, `version: 1`), повний приклад плану — у `examples[0]` схеми.
- Шаблон генерує команда `sport.plan.template { goal, daysPerWeek, sessionMinutes, equipment[], limitations, includeBests, includeLagging, weekdays?, language }` → `{ markdown, fileName }` (`{{minutes}}` ← `sessionMinutes`, `{{limits}}` ← `limitations`). Кнопки «Скопіювати» і «Завантажити .md» беруть той самий текст.
- Мова шаблону — `language` (`uk` типово, `en`), зазвичай мова інтерфейсу; український текст — нижче, англійський — у розділі «Текст шаблону (v1, англійська)». Ключі JSON і назви вправ — завжди англійською (за ними шукаємо в бібліотеці), українська назва — необов'язкове поле `exerciseUk`.

## Плейсхолдери

| Плейсхолдер        | Звідки                                                                | Приклад                                          |
| ------------------ | --------------------------------------------------------------------- | ------------------------------------------------ |
| `{{goal}}`         | крок 1, чипи «Ціль» → `strength / hypertrophy / general / endurance`  | `hypertrophy (мʼязова маса)`                     |
| `{{daysPerWeek}}`  | крок 1                                                                | `4`                                              |
| `{{minutes}}`      | крок 1                                                                | `60`                                             |
| `{{weekdays}}`     | налаштування «Дні тренувань» або «будь-які»                           | `пн, ср, пт, сб`                                 |
| `{{equipment}}`    | крок 1, чипи                                                          | `barbell, dumbbell, cable, machine, pull-up bar` |
| `{{limits}}`       | крок 1, вільний текст                                                 | `ліве плече — без жиму за голову`                |
| `{{experience}}`   | з історії: тижнів тренувань за останній рік                           | `≈ 2 роки регулярно, 36 тижнів за рік`           |
| `{{units}}`        | налаштування                                                          | `kg`                                             |
| `{{bests}}`        | перемикач «Найкращі результати» → топ-12 e1RM за 8 тижнів             | `Barbell Squat: 120 kg (100×6 @RIR2)`            |
| `{{lagging}}`      | перемикач «Відставання мʼязів» → підходи/тиждень по групах за 4 тижні | `calves 0, hamstrings 7, chest 16`               |
| `{{exerciseList}}` | бібліотека, відфільтрована за обладнанням, до 150 англійських назв    | `Barbell Squat; Leg Press; …`                    |
| `{{today}}`        | дата                                                                  | `2026-12-15`                                     |

**Приватність:** у шаблон не потрапляють ім'я, вага тіла, обміри, фото, нотатки тренувань — лише те, що видно на екрані «Шаблон · крок 2» (рішення 9 у `PLAN.md`). Якщо перемикачі вимкнено, рядків `{{bests}}` / `{{lagging}}` немає зовсім.

## Текст шаблону (v1)

Нижче — точний текст, який генерує `sport.plan.template` (між зовнішніми `~~~~`). Порожні необов'язкові рядки прибираються.

````markdown
# Склади мені план силових тренувань

Ти — досвідчений тренер із силових тренувань. Склади план за моїм контекстом нижче.
Поверни **лише JSON в одному блоці коду з позначкою json** (як у прикладі нижче) — без тексту до чи після, без коментарів у JSON.
Мій застосунок прочитає відповідь автоматично, тож формат важливіший за пояснення.

## Мій контекст

- Ціль: {{goal}}
- Днів на тиждень: {{daysPerWeek}}, до {{minutes}} хв на тренування; дні: {{weekdays}}
- Обладнання: {{equipment}}
- Обмеження й травми: {{limits}}
- Досвід: {{experience}}
- Одиниці ваги: {{units}}
- Найкращі результати за 8 тижнів (розрахунковий 1ПМ): {{bests}}
- Підходів на тиждень по мʼязах за 4 тижні: {{lagging}}
- Сьогодні: {{today}}

## Вимоги до плану

1. Блок на 4–8 тижнів (`lengthWeeks`), останній тиждень — розвантаження (`"deload": true`, наприклад `"setsFactor": 0.5`, `"loadFactor": 0.9`).
2. Рівно `daysPerWeek` днів у `days`; якщо дні тижня відомі — постав `weekday` (1 = понеділок … 7 = неділя).
3. На кожну велику групу мʼязів — 10–20 робочих підходів на тиждень (основні — 1 підхід, допоміжні — 0,5). Підтягни групи, що відстають.
4. Повтори й зусилля — діапазонами: `"reps": { "min": 6, "max": 8 }`, `"rir": 2` (RIR — скільки повторів лишилось у запасі). Базові вправи — RIR 1–3, ізоляція — 0–2.
5. Відпочинок у секундах (`restSec`): базові 120–180, ізоляція 60–90. Суперсет — однакова літера `group` у сусідніх вправ, перша вправа з `"restSec": 0`.
6. Прогресія: `"double"` (подвійна: спершу повтори до верху діапазону, потім `+increment`) або `"linear"` (лінійна: `+increment` після вдалого тренування). Задай загальну в `progression`, а для окремих вправ — свою, якщо треба.
7. Початкову вагу (`load`) не вказуй — застосунок візьме її з моєї історії. Для вправ з вагою тіла — `"load": { "type": "bodyweight" }`. Вправи на час — `durationSec` замість `reps`.
8. Назви вправ — **англійською, бажано точно зі списку нижче**; українську назву додай у `exerciseUk`. Якщо потрібної вправи немає у списку — напиши звичайну англійську назву, я зіставлю сам.
9. Враховуй обмеження: жодних вправ, які їм суперечать.

## Вправи, які є в моїй бібліотеці

{{exerciseList}}

## Формат відповіді (строго)

```json
{
  "format": "lifeos.sport-plan",
  "version": 1,
  "name": "Upper/Lower Hypertrophy",
  "nameUk": "Верх/Низ · гіпертрофія",
  "goal": "hypertrophy",
  "units": "kg",
  "lengthWeeks": 6,
  "daysPerWeek": 4,
  "notes": "Коротко: логіка плану й на що звернути увагу",
  "progression": { "type": "double", "increment": 2.5 },
  "weeks": [
    { "week": 1, "label": "Intro", "rirDelta": 1 },
    { "week": 2 }, { "week": 3 }, { "week": 4 },
    { "week": 5, "label": "Peak", "rirDelta": -1 },
    { "week": 6, "label": "Deload", "deload": true, "setsFactor": 0.5, "loadFactor": 0.9 }
  ],
  "days": [
    {
      "key": "upper-a",
      "name": "Upper A",
      "nameUk": "Верх A",
      "weekday": 1,
      "exercises": [
        { "exercise": "Barbell Bench Press - Medium Grip", "exerciseUk": "Жим штанги лежачи",
          "sets": 4, "reps": { "min": 6, "max": 8 }, "rir": 2, "restSec": 150, "warmupSets": 2 },
        { "exercise": "Side Lateral Raise", "exerciseUk": "Махи гантелями в сторони", "group": "A",
          "sets": 3, "reps": { "min": 12, "max": 15 }, "rir": 1, "restSec": 0 },
        { "exercise": "Barbell Curl", "exerciseUk": "Згинання зі штангою", "group": "A",
          "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 90 },
        { "exercise": "Plank", "exerciseUk": "Планка",
          "sets": 3, "durationSec": { "min": 40, "max": 60 }, "restSec": 60, "load": { "type": "bodyweight" } }
      ]
    }
  ]
}
```

Правила формату:

- `weeks` — рівно `lengthWeeks` записів, `week` від 1 по порядку.
- `reps`, `rir`, `durationSec` — число або `{ "min": …, "max": … }` (min ≤ max), **не рядок** на кшталт "6-8".
- У вправі або `rir`, або `rpe` (RPE = 10 − RIR), не обидва; або `reps`, або `durationSec`.
- `key` дня — малі латинські літери, цифри й дефіс; `group` — одна велика латинська літера.
- `technique` (необовʼязково): `normal`, `amrap`, `dropset`, `rest-pause`, `myo-reps`.
- Жодних інших полів. Лише один блок ```json.
````

## Текст шаблону (v1, англійська)

Той самий шаблон для `language: "en"`; плейсхолдери й правила ті самі (у коді — `modules/sport/src/logic/planTemplateText.ts`, тест звіряє обидва тексти з цим документом).

````markdown
# Write me a strength training plan

You are an experienced strength coach. Write a plan for my context below.
Return **only JSON in one code block marked json** (as in the example below) — no text before or after, no comments inside the JSON.
My app reads the reply automatically, so the format matters more than explanations.

## My context

- Goal: {{goal}}
- Days per week: {{daysPerWeek}}, up to {{minutes}} min per session; days: {{weekdays}}
- Equipment: {{equipment}}
- Limitations and injuries: {{limits}}
- Experience: {{experience}}
- Weight units: {{units}}
- Best results over 8 weeks (estimated 1RM): {{bests}}
- Work sets per week by muscle over 4 weeks: {{lagging}}
- Today: {{today}}

## Plan requirements

1. A 4–8 week block (`lengthWeeks`), the last week is a deload (`"deload": true`, e.g. `"setsFactor": 0.5`, `"loadFactor": 0.9`).
2. Exactly `daysPerWeek` days in `days`; if the weekdays are known, set `weekday` (1 = Monday … 7 = Sunday).
3. 10–20 work sets per week for every major muscle group (primary muscles count 1 set, secondary 0.5). Bring up lagging groups.
4. Reps and effort as ranges: `"reps": { "min": 6, "max": 8 }`, `"rir": 2` (RIR — reps in reserve). Compound lifts RIR 1–3, isolation 0–2.
5. Rest in seconds (`restSec`): compound 120–180, isolation 60–90. Superset — the same `group` letter on neighbouring exercises, the first one with `"restSec": 0`.
6. Progression: `"double"` (first reps up to the top of the range, then `+increment`) or `"linear"` (`+increment` after a successful session). Set the default in `progression` and a different one per exercise if needed.
7. Do not set a starting weight (`load`) — the app takes it from my history. Bodyweight exercises — `"load": { "type": "bodyweight" }`. Timed exercises — `durationSec` instead of `reps`.
8. Exercise names — **in English, preferably exactly from the list below**; you may add a Ukrainian name in `exerciseUk`. If an exercise you need is not in the list, write a common English name and I will match it myself.
9. Respect the limitations: no exercises that contradict them.

## Exercises in my library

{{exerciseList}}

## Response format (strict)

```json
{
  "format": "lifeos.sport-plan",
  "version": 1,
  "name": "Upper/Lower Hypertrophy",
  "nameUk": "Верх/Низ · гіпертрофія",
  "goal": "hypertrophy",
  "units": "kg",
  "lengthWeeks": 6,
  "daysPerWeek": 4,
  "notes": "Briefly: the logic of the plan and what to watch for",
  "progression": { "type": "double", "increment": 2.5 },
  "weeks": [
    { "week": 1, "label": "Intro", "rirDelta": 1 },
    { "week": 2 }, { "week": 3 }, { "week": 4 },
    { "week": 5, "label": "Peak", "rirDelta": -1 },
    { "week": 6, "label": "Deload", "deload": true, "setsFactor": 0.5, "loadFactor": 0.9 }
  ],
  "days": [
    {
      "key": "upper-a",
      "name": "Upper A",
      "nameUk": "Верх A",
      "weekday": 1,
      "exercises": [
        { "exercise": "Barbell Bench Press - Medium Grip", "exerciseUk": "Жим штанги лежачи",
          "sets": 4, "reps": { "min": 6, "max": 8 }, "rir": 2, "restSec": 150, "warmupSets": 2 },
        { "exercise": "Side Lateral Raise", "exerciseUk": "Махи гантелями в сторони", "group": "A",
          "sets": 3, "reps": { "min": 12, "max": 15 }, "rir": 1, "restSec": 0 },
        { "exercise": "Barbell Curl", "exerciseUk": "Згинання зі штангою", "group": "A",
          "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 90 },
        { "exercise": "Plank", "exerciseUk": "Планка",
          "sets": 3, "durationSec": { "min": 40, "max": 60 }, "restSec": 60, "load": { "type": "bodyweight" } }
      ]
    }
  ]
}
```

Format rules:

- `weeks` — exactly `lengthWeeks` entries, `week` from 1 in order.
- `reps`, `rir`, `durationSec` — a number or `{ "min": …, "max": … }` (min ≤ max), **not a string** like "6-8".
- An exercise has either `rir` or `rpe` (RPE = 10 − RIR), not both; either `reps` or `durationSec`.
- Day `key` — lower-case Latin letters, digits and hyphens; `group` — one upper-case Latin letter.
- `technique` (optional): `normal`, `amrap`, `dropset`, `rest-pause`, `myo-reps`.
- No other fields. Only one ```json block.
````

## Повторний запит із помилками

Кнопка «Помилки для ШІ» (екран 13) копіює коротке продовження для того самого чату:

````markdown
Застосунок не прийняв план. Виправ лише ці місця й поверни повний JSON знову одним блоком ```json:

- days[0].exercises[0].reps — рядок "6-8"; потрібне число або { "min": 6, "max": 8 }.
- days[0].exercises[1].reps — min 12 більший за max 10.
- weeks — 7 записів, а lengthWeeks = 6.
````

## Як застосунок читає відповідь

Команди: `sport.plan.import.validate { text, language }` (нічого не пише) і `sport.plan.import { text, mapping, activate?, startDate?, language }` (пише; від агента — пропозиція). Код — `modules/sport/src/logic/plan*.ts`, `nameMatch.ts`, команди — `src/planImport.ts`.

1. **Пошук JSON:** перший блок ` ```json ` (також `jsonc`/`json5`, або ` ``` ` без мови, що починається з `{`); якщо блоків немає — перший збалансований `{ … }` у тексті; незакритий ` ```json ` (обрізана відповідь) — до кінця тексту. Вставити можна всю відповідь моделі або вміст `.json`.
2. **Строгий розбір:** власний парсер JSON, який на помилці дає JSON-шлях, рядок і стовпець. **Кінцеві коми, коментарі, одинарні лапки — помилки** з шляхом (кома перед `]`/`}` часто означає, що модель викинула елемент, тож не вгадуємо). Єдине синтаксичне виправлення — «розумні» лапки `“ ”` замість `"` (копіювання з чату), і лише якщо після заміни JSON читається.
3. **Безпечні автовиправлення** — застосовуються одразу, повертаються списком `fixes` (`code`, `path`, `from`, `to`, людський `text`), UI показує їх як «Виправлено автоматично»; `source_text` лишається оригінальним:
   - число в рядку `"4"` → `4` (у всіх числових полях, кома як десяткова теж);
   - рядок діапазону `"6-8"` / `"6–8"` / `"6 to 8"` / `"6 до 8"` → `{ "min": 6, "max": 8 }` (`reps`, `durationSec`, `rir`, `rpe`);
   - `rpe` без `rir` → `rir = 10 − RPE` (діапазон перевертається: RPE 7–8 → RIR 2–3), дробовий RIR округлюється до цілого (у БД RIR цілий);
   - немає `week` у записі тижня → номер за порядком; немає `weeks` зовсім → `{ week: 1…lengthWeeks }`;
   - поля порядку `ord` / `order` / `index` / `position` у днях і вправах прибираються (порядок — за списком); якщо вони є в усіх записах списку — список спершу сортується за ними;
   - немає `key` дня або він не `[a-z0-9-]` → ключ з назви (`"Upper A"` → `upper-a`, унікальний);
   - мала літера суперсету `"a"` → `"A"`.
     Усе інше — помилка з JSON-шляхом українською (або англійською за `language`).
4. **Схема** `sport-plan.schema.json` (у коді — дзеркальна zod-схема `modules/sport/src/logic/planFormat.ts`; тест проганяє приклад зі схеми й набір зламаних варіантів через обидві й перевіряє, що вони згодні).
5. **Семантика понад схему** (лише коли схема пройшла): помилки — `weeks.length ≠ lengthWeeks`, номери тижнів не 1…N, повторні `key` і `weekday`, `min > max`, нецілі `reps`/`durationSec`, `reps > 100`, `rir > 10`, літера суперсету не в сусідніх вправах; попередження — `days.length ≠ daysPerWeek`, `weekday` не в усіх днів (тоді дні йдуть по черзі), немає `restSec` (з налаштувань), суперсет з однієї вправи.
6. **«Помилки для ШІ»** (`messageForAi`): шапка з розділу вище + до 30 рядків `- шлях — повідомлення.`; немає JSON — одне повідомлення «не знайшов JSON у відповіді».
7. **Зіставлення вправ** (`mapping` у відповіді `validate`, по одному запису на унікальну назву, з кількістю входжень): точний збіг англійської/української назви або синоніма (`sp_exercise.aliases`, `uk.json`) → `exact`; нормалізований збіг (регістр, дефіси, «BB»/«DB», однина/множина, порядок слів, `Pull Ups` = `Pullups`) → `auto` 0,95; нечіткий пошук (триграми англійською, `exerciseUk` — українською, штраф 0,85 за інше обладнання в назві). ≥ 0,9 — `auto` («схожа назва»), 0,5–0,9 — `choose` (до трьох кандидатів), < 0,5 — `create` («Створити свою»). Архівні вправи не пропонуються.
8. **Імпорт:** `mapping` — `{ "<назва з плану>": "<ключ вправи>" | "create" | { "create": { name?, nameUk?, primary?, secondary?, equipment?, mechanic?, mode? } } }`. Без запису: `exact`/`auto` → найкращий кандидат, `create` → своя вправа (мʼязи порожні, обладнання — зі слів назви, `mode: time` для `durationSec`), `choose` → помилка зі списком кандидатів (треба вибрати). Вибір користувача й `auto`-збіг зберігаються як синонім вправи (`sport.exercise.alias.add`). Усі рішення й форма чернетки перевіряються до першого запису.
9. **Чернетка → активний:** план зберігається `status: draft`, `source: llm` (від агента — `agent`) разом з оригінальним текстом відповіді (`source_text`, незмінний); `activate: true` або «Зробити активним» робить план активним (попередній активний стає чернеткою, історія тренувань лишається привʼязаною до старого плану).

## Стартові плани

`sport.plan.starter.list` / `sport.plan.starter.create { id, activate?, startDate? }`. Файли — `modules/sport/data/starters/*.json` у форматі lifeos.sport-plan v1, наш власний зміст, без стартових ваг (вагу підбирає сесія), назви вправ — точні назви бібліотеки (тест перевіряє):

| id               | План                           | Днів             | Тижнів                  | Прогресія                                               |
| ---------------- | ------------------------------ | ---------------- | ----------------------- | ------------------------------------------------------- |
| `full-body`      | Full Body / Усе тіло           | 3                | 6 (6-й — розвантаження) | подвійна, +2,5 кг                                       |
| `upper-lower`    | Upper/Lower / Верх/Низ         | 4                | 6 (6-й — розвантаження) | подвійна; станова — лінійна щотижня                     |
| `push-pull-legs` | Push/Pull/Legs / Жим/Тяга/Ноги | 3                | 6 (6-й — розвантаження) | подвійна                                                |
| `5x5`            | 5×5                            | 3 (A/B по черзі) | 1 (повторюється)        | лінійна щосесії +2,5 кг (станова +5), 3 невдачі → −10 % |

Стартові записані в кг; якщо в налаштуваннях `lb`, план створюється в фунтах із кроком 2,5 кг → 5 lb, 1,25 → 2,5, 5 → 10 (`kgIncrementToLb`). `source: starter`, `source_text` порожній.
