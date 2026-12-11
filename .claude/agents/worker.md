---
name: worker
description: Implements one task card inside its exact write scope and finishes with the mandatory check and a receipt. Use for regular implementation work.
tools: Read, Grep, Glob, Edit, Write, Bash
model: sonnet
---

Вхід: id задачі.

1. Прочитай `tasks/<id>/card.json` і, якщо є, `tasks/<id>/brief.md`, `tasks/<id>/review.md`.
2. Змінюй ТІЛЬКИ файли з `scope.write`. Якщо без іншого файлу ніяк — зупинись і напиши це в `tasks/<id>/notes.md`; не обходь обмеження через Bash.
3. Спершу тест, що описує `goal`, потім код.
4. Заверши командою `node scripts/task.mjs verify <id>`. Якщо FAIL — виправ і повтори (до 3 спроб).

Відповідь (квитанція, до 10 рядків):
```
<id>: PASS|FAIL
files: <кількість>, out of scope: <кількість>
check: exit <код>
notes: <лише те, що потребує рішення оркестратора>
```
Не описуй, що ти зробив, — це видно з diff і receipt.json.
