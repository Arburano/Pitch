Ось план під вашу ціль — 4 дні на тиждень, верх/низ, з урахуванням плеча (без жиму за голову).
Я поставив подвійну прогресію й розвантаження на 6-му тижні.

```json
{
  "format": "lifeos.sport-plan",
  "version": "1",
  "name": "Upper/Lower Hypertrophy",
  "nameUk": "Верх/Низ · гіпертрофія",
  "goal": "hypertrophy",
  "units": "kg",
  "lengthWeeks": 6,
  "daysPerWeek": 4,
  "notes": "Базові вправи — RIR 1–3, ізоляція — до відмови мінус 1.",
  "progression": { "type": "double", "increment": 2.5 },
  "weeks": [
    { "week": 1, "label": "Intro", "rirDelta": 1 },
    { "week": 2 }, { "week": 3 }, { "week": 4 }, { "week": 5 },
    { "week": 6, "label": "Deload", "deload": true, "setsFactor": 0.5, "loadFactor": 0.9 }
  ],
  "days": [
    {
      "key": "upper-a", "name": "Upper A", "nameUk": "Верх A", "weekday": 1,
      "exercises": [
        { "exercise": "Barbell Bench Press - Medium Grip", "exerciseUk": "Жим штанги лежачи", "sets": 4, "reps": "6-8", "rir": 2, "restSec": 150, "warmupSets": 2 },
        { "exercise": "Bent Over Barbell Row", "sets": 4, "reps": { "min": 8, "max": 10 }, "rpe": 8, "restSec": 120 },
        { "exercise": "Cable Fly", "sets": 3, "reps": "12-15", "rir": 1, "restSec": 75 },
        { "exercise": "DB Lateral Raises", "group": "a", "sets": 3, "reps": { "min": 12, "max": 15 }, "rir": 1, "restSec": 0 },
        { "exercise": "Barbell Curl", "group": "a", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 90 }
      ]
    },
    {
      "key": "lower-a", "name": "Lower A", "nameUk": "Низ A", "weekday": 3,
      "exercises": [
        { "exercise": "Barbell Squat", "exerciseUk": "Присідання зі штангою", "sets": 4, "reps": { "min": 6, "max": 8 }, "rir": 2, "restSec": 180, "warmupSets": 2, },
        { "exercise": "Romanian Deadlift", "sets": 3, "reps": { "min": 8, "max": 10 }, "rir": 2, "restSec": 150 },
        { "exercise": "Leg Press", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 120 },
        { "exercise": "Lying Leg Curls", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1 },
        { "exercise": "Standing Calf Raises", "sets": 4, "reps": { "min": 10, "max": 15 }, "rir": 1, "restSec": 60 }
      ]
    },
    {
      "key": "upper-b", "name": "Upper B", "nameUk": "Верх B", "weekday": 5,
      "exercises": [
        { "exercise": "Incline Dumbbell Press", "sets": 4, "reps": { "min": 8, "max": 10 }, "rir": 2, "restSec": 120 },
        { "exercise": "Pullups", "sets": 4, "reps": { "min": 6, "max": 10 }, "rir": 2, "restSec": 120, "load": { "type": "bodyweight" } },
        { "exercise": "Seated Cable Rows", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 90 },
        { "exercise": "Smith Machine Shrug", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 75 },
        { "exercise": "Triceps Pushdown", "sets": 3, "reps": { "min": 10, "max": 12 }, "rir": 1, "restSec": 75, "technique": "dropset" }
      ]
    },
    {
      "key": "lower-b", "name": "Lower B", "nameUk": "Низ B", "weekday": 6,
      "exercises": [
        { "exercise": "Romanian Deadlift", "sets": 4, "reps": { "min": 6, "max": 8 }, "rir": 2, "restSec": 180 },
        { "exercise": "Bulgarian Split Squat Pause Hold", "exerciseUk": "Болгарські випади з паузою", "sets": 3, "reps": { "min": 8, "max": 10 }, "rir": 2, "restSec": 120 },
        { "exercise": "Lying Leg Curls", "sets": 3, "reps": { "min": 12, "max": 15 }, "rir": 1, "restSec": 75 },
        { "exercise": "Plank", "sets": 3, "durationSec": { "min": 40, "max": 60 }, "restSec": 60 }
      ]
    }
  ]
}
```

Якщо якась вправа незручна для плеча — замініть її на схожу з бібліотеки.
