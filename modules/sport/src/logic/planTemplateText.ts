// Тексти шаблону плану для ШІ (v1). Українська — дослівно з docs/sport/plan-template.md
// («Текст шаблону (v1)»), англійська — звідти ж («Текст шаблону (v1, англійська)»);
// тест `planTemplate.test.ts` звіряє їх із документом. Змінюєш текст — зміни обидва місця.

export const PLAN_TEMPLATE_UK = `# Склади мені план силових тренувань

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

1. Блок на 4–8 тижнів (\`lengthWeeks\`), останній тиждень — розвантаження (\`"deload": true\`, наприклад \`"setsFactor": 0.5\`, \`"loadFactor": 0.9\`).
2. Рівно \`daysPerWeek\` днів у \`days\`; якщо дні тижня відомі — постав \`weekday\` (1 = понеділок … 7 = неділя).
3. На кожну велику групу мʼязів — 10–20 робочих підходів на тиждень (основні — 1 підхід, допоміжні — 0,5). Підтягни групи, що відстають.
4. Повтори й зусилля — діапазонами: \`"reps": { "min": 6, "max": 8 }\`, \`"rir": 2\` (RIR — скільки повторів лишилось у запасі). Базові вправи — RIR 1–3, ізоляція — 0–2.
5. Відпочинок у секундах (\`restSec\`): базові 120–180, ізоляція 60–90. Суперсет — однакова літера \`group\` у сусідніх вправ, перша вправа з \`"restSec": 0\`.
6. Прогресія: \`"double"\` (подвійна: спершу повтори до верху діапазону, потім \`+increment\`) або \`"linear"\` (лінійна: \`+increment\` після вдалого тренування). Задай загальну в \`progression\`, а для окремих вправ — свою, якщо треба.
7. Початкову вагу (\`load\`) не вказуй — застосунок візьме її з моєї історії. Для вправ з вагою тіла — \`"load": { "type": "bodyweight" }\`. Вправи на час — \`durationSec\` замість \`reps\`.
8. Назви вправ — **англійською, бажано точно зі списку нижче**; українську назву додай у \`exerciseUk\`. Якщо потрібної вправи немає у списку — напиши звичайну англійську назву, я зіставлю сам.
9. Враховуй обмеження: жодних вправ, які їм суперечать.

## Вправи, які є в моїй бібліотеці

{{exerciseList}}

## Формат відповіді (строго)

\`\`\`json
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
\`\`\`

Правила формату:

- \`weeks\` — рівно \`lengthWeeks\` записів, \`week\` від 1 по порядку.
- \`reps\`, \`rir\`, \`durationSec\` — число або \`{ "min": …, "max": … }\` (min ≤ max), **не рядок** на кшталт "6-8".
- У вправі або \`rir\`, або \`rpe\` (RPE = 10 − RIR), не обидва; або \`reps\`, або \`durationSec\`.
- \`key\` дня — малі латинські літери, цифри й дефіс; \`group\` — одна велика латинська літера.
- \`technique\` (необовʼязково): \`normal\`, \`amrap\`, \`dropset\`, \`rest-pause\`, \`myo-reps\`.
- Жодних інших полів. Лише один блок \`\`\`json.`;

export const PLAN_TEMPLATE_EN = `# Write me a strength training plan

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

1. A 4–8 week block (\`lengthWeeks\`), the last week is a deload (\`"deload": true\`, e.g. \`"setsFactor": 0.5\`, \`"loadFactor": 0.9\`).
2. Exactly \`daysPerWeek\` days in \`days\`; if the weekdays are known, set \`weekday\` (1 = Monday … 7 = Sunday).
3. 10–20 work sets per week for every major muscle group (primary muscles count 1 set, secondary 0.5). Bring up lagging groups.
4. Reps and effort as ranges: \`"reps": { "min": 6, "max": 8 }\`, \`"rir": 2\` (RIR — reps in reserve). Compound lifts RIR 1–3, isolation 0–2.
5. Rest in seconds (\`restSec\`): compound 120–180, isolation 60–90. Superset — the same \`group\` letter on neighbouring exercises, the first one with \`"restSec": 0\`.
6. Progression: \`"double"\` (first reps up to the top of the range, then \`+increment\`) or \`"linear"\` (\`+increment\` after a successful session). Set the default in \`progression\` and a different one per exercise if needed.
7. Do not set a starting weight (\`load\`) — the app takes it from my history. Bodyweight exercises — \`"load": { "type": "bodyweight" }\`. Timed exercises — \`durationSec\` instead of \`reps\`.
8. Exercise names — **in English, preferably exactly from the list below**; you may add a Ukrainian name in \`exerciseUk\`. If an exercise you need is not in the list, write a common English name and I will match it myself.
9. Respect the limitations: no exercises that contradict them.

## Exercises in my library

{{exerciseList}}

## Response format (strict)

\`\`\`json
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
\`\`\`

Format rules:

- \`weeks\` — exactly \`lengthWeeks\` entries, \`week\` from 1 in order.
- \`reps\`, \`rir\`, \`durationSec\` — a number or \`{ "min": …, "max": … }\` (min ≤ max), **not a string** like "6-8".
- An exercise has either \`rir\` or \`rpe\` (RPE = 10 − RIR), not both; either \`reps\` or \`durationSec\`.
- Day \`key\` — lower-case Latin letters, digits and hyphens; \`group\` — one upper-case Latin letter.
- \`technique\` (optional): \`normal\`, \`amrap\`, \`dropset\`, \`rest-pause\`, \`myo-reps\`.
- No other fields. Only one \`\`\`json block.`;
