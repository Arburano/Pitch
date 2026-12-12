---
name: delegate
description: Splits work into scoped task cards and hands each to a subagent with its own context — exact write scope, one mandatory check command, a receipt instead of a retelling. Use for any multi-step coding work, ports, refactors, or when the user says "делегуй", "розбий на задачі", "delegate".
---

# Делегування з обмеженим scope

Головна сесія (Opus) — оркестратор. Вона планує, пише картки задач і читає квитанції. Вона НЕ читає великі обсяги коду й не пише код задач сама.

## Три правила

1. **Точний scope.** Кожна задача має `scope.write` — шляхи/глоби, які можна змінювати. Поки задача відкрита, хук `scope-guard` блокує Edit/Write поза ним. Записи через Bash ловить `verify` через `git diff`.
2. **Обов'язкова перевірка.** Одна команда `check`, яка має завершитися з кодом 0 (тести + typecheck + lint потрібного пакета). Без неї картку не відкрити.
3. **Квитанція замість переказу.** Результат задачі — `tasks/<id>/receipt.json` від `verify` (PASS/FAIL, змінені файли, файли поза scope, exit code і хвіст виводу перевірки). Агент повертає 3–10 рядків, а не опис зробленого.

## Цикл задачі

```bash
node scripts/task.mjs new <id> "<назва>"   # створює tasks/<id>/card.json (status: draft)
# заповни goal, scope.write, scope.read, check, agent; status → ready
node scripts/task.mjs claim <id> --agent <імʼя>   # ready → in_progress, фіксує базовий коміт, вмикає scope
```

Статуси: `draft → ready → in_progress → review → done | rejected` (+ `blocked`). Дошка — `tasks/BOARD.md` (`node scripts/task.mjs board`), наступна задача — `node scripts/task.mjs next`. Правила виконавця — `tasks/README.md`, процес — `docs/AGENT_WORKFLOW.md`.

1. Якщо контексту бракує — спершу `scout` пише `tasks/<id>/brief.md` (що треба знати, без коду).
2. Виконавець (`worker` або `worker-hard`, або зовнішній агент) отримує ТІЛЬКИ: id задачі. Усе інше він читає з `tasks/<id>/card.json` і `brief.md`.
3. Виконавець заповнює `tasks/<id>/report.md` (шаблон `tasks/_templates/report.md`) і завершує через `node scripts/task.mjs report <id>` (він запускає `verify` і ставить `review`).
4. `reviewer` з чистим контекстом читає картку, звіт, квитанцію і diff, сам перезапускає `verify` і пише `tasks/<id>/review.md` (перший рядок PASS/FAIL + проблеми).
5. FAIL → `node scripts/task.mjs reject <id> --reason "…"` і назад до виконавця. Не більше 2 кіл, далі питання користувачу.
6. PASS → `node scripts/task.mjs accept <id>` (done, знімає scope) → `node scripts/task.mjs board` → коміт `<type>(<id>): …`.

## Вибір агента

| Агент | Модель | Коли |
|---|---|---|
| `scout` | haiku | прочитати код/доки й стиснути в бриф; нічого не змінює |
| `worker` | sonnet | звичайна реалізація за карткою |
| `worker-hard` | opus | нативний код, конкурентність, міграції даних, неясна архітектура |
| `reviewer` | sonnet | незалежна перевірка з чистим контекстом |
| `check-runner` | haiku | прогнати довгу команду й повернути лише помилки |

## Як писати картку

- `goal` — одне речення: що має бути правдою після задачі.
- `scope.write` — найвужче, що можливо. Не весь репозиторій і не `src/**`.
- `scope.read` — файли, з яких варто почати (не обмеження, а підказка, щоб не читати зайве).
- `check` — швидка й детермінована команда тільки для зачепленого пакета. Довгі e2e — окремою задачею.
- Задачі з непересічними scope можна запускати паралельно: `open` відмовить, якщо scope перетинаються.

## Чого не робити

- Не передавай агенту в промпті вміст файлів чи історію чату — тільки id задачі.
- Не переказуй квитанції користувачу дослівно: статус і що потребує його рішення.
- Не розширюй scope мовчки: якщо виконавцю треба інший файл, він зупиняється й пише це в квитанцію, а ти міняєш картку.
