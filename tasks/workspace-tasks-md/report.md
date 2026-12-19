# Звіт: workspace-tasks-md (W8c, частина модуля)

## Зроблено

- `modules/workspace/src/mirrorFormat.ts` — чисті функції: `projectTask`, `formatTaskLine` / `parseTaskLine`, `repeatToText` / `repeatFromText` (підмножина RRULE ↔ `every …`), `generateMirror` (детермінований, без часу генерації; «Відкриті» — ручний порядок, дерево підзадач; «Готово (30 днів)»), `parseMirror` (front matter, задачі, перенесений текст користувача), `mergeFields` (3-стороннє злиття поле за полем), `lineFields`.
- `modules/workspace/src/mirror.ts` — `MirrorCtx`, `MirrorFs`, стан у `local_meta` (`ws.mirror:<key>`), атомарний запис, команди `ws.mirror.export {projectId?, modifiedAt?}`, `ws.mirror.import {path, modifiedAt?}`, `ws.mirror.rebuild`, `ws.mirror.status {projectId?}` у масиві `workspaceMirrorCommands`; `mirrorKeyOfTask`.
- Тести: `mirrorFormat.test.ts` (39: повтори, рядок у всіх статусах/пріоритетах/датах/часі/повторах, юнікод, точний макет, детермінованість, збереження тексту користувача й заголовків, CRLF/BOM, злиття), `mirror.test.ts` (15: експорт/unchanged, rename без перезапису, тека проєкту, імпорт-перед-експортом, complete з повтором, reopen/cancel/очищення, конфлікти в обидва боки, нові рядки й підзадачі, ідемпотентність після збою, зниклий рядок не видаляє, невідомі/видалені задачі, чужі файли, без стану, status/rebuild, пропозиції агента).
- `docs/workspace/PROACTIVE.md`, рішення 30 — підрозділ «Реалізація модуля».
- Рішення й «Перевірити власнику» — `tasks/workspace-tasks-md/notes.md`.

## Для картки під'єднання застосунку

1. Зареєструвати `workspaceMirrorCommands` у Registry застосунку з `MirrorCtx`: `notes.fs`/`notes.root` — ті самі, що в `NotesCtx`; `ensureFolder: (name) => notesStore.ensureFolder(name).then(r => r.path)`.
2. Після мутацій задач/проєктів — дебаунс 2 с → `ws.mirror.export` (`projectId` з `mirrorKeyOfTask`; при переміщенні — обидва проєкти або без `projectId`); при старті — `ws.mirror.export` без `projectId`. Виклики серіалізувати (одна черга для export/import).
3. Вотчер (ПК — `notify` на теку нотаток; Android — при відкритті/поверненні): змінений `*/Задачі.md` → `ws.mirror.import { path, modifiedAt: mtime }`. Власний запис дзеркала не дає змін (хеш збігається) — імпорт поверне 0 змін; можна ігнорувати події одразу після експорту.
4. Перемикач `ws.mirror.enabled` (ws_setting з W8a/W8d): команди перемикач не перевіряють — перевіряє застосунок. Вимкнення не видаляє файли.
5. `result.conflicts` → тост і запис у «Журнал» проєкту; `updated.length` → тост «Оновлено задач: N».
6. `modules/notes`: `notes.search` має пропускати файли з `lifeos: tasks` (окрема зміна в notes); після запису дзеркала індекс нотаток оновлюється вотчером або `notes.rebuild`.
7. CLI: `life ws mirror rebuild` — потрібен `MirrorCtx` з `nodeFs` і теками нотаток у `apps/cli`.

## Перевірки

Див. нижче (`check`, `pnpm lint`, `pnpm test`).
