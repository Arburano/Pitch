PASS

Проблем: 1 (не блокує).

- apps/archive/src/features/item/FactCheck.tsx:3 — невикористаний імпорт `cn` з "@study/ui" (biome lint/correctness/noUnusedImports, єдине попередження) — `pnpm biome check apps/archive`; виправлення: прибрати рядок.

Перевірено, зауважень немає:
- Закриті (localOnly) теми: Ask і Research фільтрують записи через `openEntries` до `passagesFor`; факт-чек запису кидає `PrivateItem` до будь-якого виклику Llm/вебу (і в UI `blocked`); правила ті самі, що в `inbox.research`/`inbox.factcheck`. Тести це покривають.
- Ключі лише з `platform.secrets` (`gemini.key`, `keenable.key`); у mock — підставні Llm/WebSearch.
- Помилки: `aiProblem` -> needs_key, key_rejected, quota з часом, offline; кнопка до Settings.
- `factcheck.json` пишеться через `vault.writeItemLayer` + `FactCheckReport.toJson` (schemaVersion 1, формат Flutter), «Перевірити знову» перезаписує, показується «Checked {date}».
- Джерела відкриваються лише через `platform.openUrl`; рядки є в uk і en (по 53 однакових ключів у вибірці).
- `node scripts/task.mjs verify ui-research`: PASS (67 тестів).
