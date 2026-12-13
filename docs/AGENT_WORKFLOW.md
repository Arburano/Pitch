# Робочий процес з агентами-виконавцями

Будь-який кодувальний агент (Codex, Gemini CLI, Cursor, інша сесія Claude) може взяти картку задачі, виконати її в межах scope, запустити перевірку й лишити звіт. Оркестратор лише пише картки й читає звіти.

## Ролі

- **Оркестратор** — пише `tasks/<id>/card.json`, перевіряє звіти, робить `accept`/`reject`, коміттить.
- **Виконавець** — реалізує задачу в `scope.write`, пише `report.md`, не коміттить.
- **Рецензент** (необовʼязково) — другий агент з чистим контекстом; пише `review.md` (перший рядок PASS/FAIL).

## Життєвий цикл

```
draft ──► ready ──claim──► in_progress ──report──► review ──accept──► done
                              ▲  │                    │
                              │  └──block──► blocked  └──reject──► in_progress
                              └──────────────────────────────────────┘
```

Статус — поле `status` у `card.json`. Картки без нього отримують статус із receipt/review (закрита, receipt PASS і review PASS → `done`).

## Команди (`node scripts/task.mjs …`, або `pnpm task …`)

| Команда                     | Хто         | Дія                                                                 |
| --------------------------- | ----------- | ------------------------------------------------------------------- |
| `new <id> "<назва>"`        | оркестратор | нова картка, статус `draft`                                         |
| `claim <id> --agent <імʼя>` | виконавець  | `ready → in_progress`, записує агента, `open`                       |
| `report <id>`               | виконавець  | потрібен заповнений `report.md`; запускає `verify`; PASS → `review` |
| `block <id> --reason`       | виконавець  | статус `blocked` з причиною                                         |
| `accept <id>`               | оркестратор | `review → done`, знімає scope-lock                                  |
| `reject <id> --reason`      | оркестратор | назад у `in_progress` з причиною                                    |
| `next`                      | оркестратор | перша `ready` задача, scope якої не перетинається з активними       |
| `board [--check]`           | усі         | перегенерує `tasks/BOARD.md`; `--check` падає, якщо він застарів    |

## Запуск виконавця

Вставте агенту (Codex, Gemini CLI, інша сесія Claude):

> Take task `<id>`: read AGENTS.md and tasks/README.md, then tasks/<id>/card.json

Виконавець робить `claim`, працює, закінчує `report`. Оркестратор читає `tasks/<id>/report.md` і `receipt.json`.

## Коміти

Коміттить лише оркестратор після `accept`: `<type>(<id>): …`. Виконавець ніколи не робить `commit`/`push`.

## Що є лише в Claude Code

`.claude/agents/*` і хук `.claude/hooks/scope-guard.mjs` (блокує Edit/Write поза scope під час роботи) — додатки Claude Code, не обовʼязкові. Для інших агентів межу scope перевіряє `verify` за `git diff`: файл поза `scope.write` = FAIL.
