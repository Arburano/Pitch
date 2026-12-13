# workspace-schema: PASS

- schema.ts: таблиці `ws_project`, `ws_task` (syncColumns, індекси project/due_local_date/status).
- tables.ts: обидві в SYNCED_TABLES (lww).
- Міграція `0005_spooky_sasquatch.sql` + meta + migrations.gen.ts (згенеровано).
- Тести: `packages/db/src/workspace.test.ts` (insert/defaults, soft delete, сьогоднішні задачі, JSON roundtrip).
- Доки: ARCHITECTURE §4, рішення №2 у docs/workspace/PLAN.md.
- verify: PASS, 0 поза scope, check exit 0.
