PASS

Перевірка картки зелена (biome, typecheck vault/inbox/cli, vitest vault 67, inbox 162).

Попередні зауваження:
1. Zip з префіксом `Inbox/` відновлюється: backup.test.ts:253 (memory IO, зняття префікса, zip-slip `Inbox/../evil.txt` відхилено, наявне не перезаписується, `.partial` пропущено) і backupIo.test.ts:73 (nodeBackupIo). OK.
2. Колізія імені: `BackupExistsError` + CLI-імена з секундами; тест backupIo.test.ts:73-82 і backup.test.ts:37. OK.
3. CRC на Node extract: тест backupIo.test.ts:92 (помилка, нічого не лишається). OK.
4. Невідомі ключі `backup` у CLI: apps/cli/src/main.ts:94-98 зливає з наявним розділом. Це виправлено, але тесту немає (CLI не покритий тестами). Дрібниця, не блокує.

Проблем, що блокують: 0.
