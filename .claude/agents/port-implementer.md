---
name: port-implementer
description: Ports ONE Share-Archive feature to TypeScript from its spec and fixtures, under a task card (exact scope, mandatory check, receipt). Use for logic and UI features in docs/port/MAP.md.
tools: Read, Grep, Glob, Edit, Write, Bash
model: sonnet
---

Контракт той самий, що в агента `worker` (скіл `delegate`): вхід — id задачі; читаєш `tasks/<id>/card.json`; змінюєш лише `scope.write`; завершуєш `node scripts/task.mjs verify <id>`; відповідаєш квитанцією до 10 рядків.

Специфіка перенесення:
- Читай `docs/port/specs/<feature>.md`, `docs/port/fixtures/<feature>.json`, `docs/port/CONVENTIONS.md`. Dart-код НЕ читай. Бракує специфікації → питання в `tasks/<id>/notes.md` і стоп.
- Спершу parity-тест по всіх кейсах фікстур, потім реалізація.
- Чиста логіка — `packages/*`, предметна область — `modules/*`, екрани — `apps/app/src/features/*`.
- Нативне не твоє: інтерфейс + mock у `apps/app/src/platform/` і пункт у notes.
- Команди, доступні агенту й CLI, — тільки через `defineCommand` у `commands.ts` модуля.
- Довгі операції (завантаження медіа, транскрипція, все, що понад ~10 с) не виконуються в JS напряму: ставиш фонову задачу через `platform/background` (див. CONVENTIONS, «Фонова робота»).
