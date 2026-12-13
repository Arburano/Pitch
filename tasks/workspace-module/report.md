# workspace-module — звіт

Зроблено `modules/workspace` (`@study/workspace-module`) за зразком `modules/finance`.

- Команди (`workspaceCommands`): `ws.project.add|list|get|update|archive`, `ws.task.add|list|get|update|complete|reopen|delete|move|parse|quick`, `ws.today`, `ws.review.summary`. Мутації — `mutates: true`; `ws.task.parse` — немутуюче прев'ю. Запис лише через `createRepository`.
- Чисті функції: `parseQuick`, `nextReminders`, `parseRepeat`/`nextOccurrence`/`anchoredRule`, дати в поясі.

## Виправлення після рев'ю

1. Повтор ідемпотентний: наступник з id `uuidv5("ws:next:<taskId>")`, перевірка наявного (разом із видаленими), PK-конфлікт → наявний рядок. Тести: подвійний тап (паралельно), complete → reopen → complete іншого дня, видалений наступник, два пристрої → той самий id. Без спільної транзакції (немає API в `packages/db`, поза scope) — пояснення в notes.md.
2. `ws.task.update {dueDate:null}` для повторюваної задачі → `invalid`, якщо в тому ж виклику немає `repeat:null`. Тест.
3. MONTHLY + BYMONTHDAY: перший такий день строго після терміну (12-10 → 12-15, 12-20 + 25 → 12-25, 12-20 + 15 → 01-15, INTERVAL=2). Тести.
4. Нова `ws.task.parse` (немутуюча); `dryRun` прибрано з `ws.task.quick`, в її описі — вказівка агенту на parse + add. `source = "agent"` при `ctx.caller === "agent"` для будь-якого створення, `quick` — лише швидке додавання користувача. Тести.
5. «о 20.05» — не час; `20.05` — завжди дата. Тести.
6. `p1`…`p4` більше не пріоритет; «цього/цієї/наступного/наступної <день>» і знахідний відмінок («у/в середу») розпізнаються, назва не псується. Тести.

Тести: 162 (biome, typecheck зелені). Рішення — `docs/workspace/PLAN.md` п. 3 і `tasks/workspace-module/notes.md`.
