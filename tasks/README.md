# Задачі: правила для виконавця

Ти виконавець (Codex, Gemini CLI, Cursor, інший Claude — неважливо). Читай лише `AGENTS.md` і `tasks/<id>/card.json` (та `brief.md`, `review.md`, якщо є).

1. `node scripts/task.mjs claim <id> --agent <твоє-імʼя>` — якщо картка ще `ready`.
2. Пиши лише в `scope.write` картки. `verify` падає, якщо змінено файл поза scope. Інший файл потрібен — зупинись і напиши в `tasks/<id>/report.md`.
3. Спершу тест, що описує `goal`, потім код.
4. Ніколи не роби `git commit` / `git push` і не редагуй чужі картки.
5. Скопіюй `tasks/_templates/report.md` у `tasks/<id>/report.md` і заповни (українською, без `TODO`).
6. Заверши `node scripts/task.mjs report <id>` — він запускає `verify` і ставить статус `review`. FAIL → виправ і повтори.
7. Якщо заблокований: `node scripts/task.mjs block <id> --reason "<чому>"`.

Статуси: `draft → ready → in_progress → review → done | rejected` (+ `blocked`). Дошка: [BOARD.md](BOARD.md). Оркестратор: `accept` / `reject --reason`, `next`, `board`. Деталі — `docs/AGENT_WORKFLOW.md`.
