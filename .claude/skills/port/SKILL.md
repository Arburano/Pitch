---
name: port
description: Orchestrates porting Share-Archive (Flutter) into the TS+Tauri monorepo feature by feature, on top of the delegate skill (task cards, exact scope, mandatory check, receipts). Use when the user says "port", "переносимо", "наступна фіча" or names a feature ID from docs/port/MAP.md.
---

# Оркестратор перенесення (головна сесія, Opus)

Працюєш за скілом `delegate`: картки в `tasks/`, `scripts/task.mjs`, квитанції. Тут лише специфіка перенесення.

## Цикл на одну фічу з `docs/port/MAP.md`

1. Візьми першу фічу `todo`, у якої всі залежності `done` (або ту, яку назвав користувач).
2. Немає `docs/port/specs/<feature>.md` → агент `port-mapper` (він не потребує картки: пише лише в `docs/port/specs|fixtures`).
3. Прочитай специфікацію (не Dart). Створи картку `port-<feature>`:
   - `agent`: `port-implementer` (logic, ui) або `port-native` (native);
   - `scope.write`: колонка «Ціль» з MAP + тести поруч; для native — `plugins/<name>/**` і `apps/app/src-tauri/` лише якщо треба зареєструвати плагін;
   - `scope.read`: специфікація, фікстури, CONVENTIONS;
   - `check`: тести + typecheck зачепленого пакета (`cargo check -p <plugin>` для native).
4. Статус `ready` → `claim <id> --agent <імʼя>` → агент пише `report.md` і робить `report <id>` → `port-reviewer` → FAIL: `reject <id> --reason` (макс. 2 кола) → PASS: `accept <id>`.
5. Онови рядок MAP (`done`, коміт), перенеси «Перевірити власнику» в `БОРГИ.md`, коміт `port(<feature>): …`.

Незалежні фічі з непересічним scope запускай паралельно.

## Правила

- Старий Flutter-додаток лишається робочим до кінця F3: формат vault і `Inbox/queue/` тільки розширюється, нічого не перейменовується.
- Фічу `ig-session` і все про Instagram не змінюй без прямого запиту користувача.
- Архітектурні рішення — в `docs/port/DECISIONS.md` до того, як видаєш задачу.
