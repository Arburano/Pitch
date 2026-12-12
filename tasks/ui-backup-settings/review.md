PASS

Проблем: 0.

Перевірено:
- `node scripts/task.mjs verify ui-backup-settings` — PASS (17 файлів, 0 поза scope, check exit 0: biome, typecheck, vitest 97/97).
- Політика: localStorage `archive.backup`, `parseBackupPolicy` терпимо читає відсутнє, зламане й часткове JSON; у `Inbox/` не потрапляє.
- Усі налаштування з картки є: тека (вибір через `pickFolder` і `allowDir`, скидання), автокопія, інтервал (вимкнено, коли авто вимкнено), keep, макс. розмір, «Теми в копії» (include, ліміт, період для кожної теми і «Без теми»), остання копія й оцінка розміру з пропущеними байтами та попередженням `tooLarge`, створити, відновити.
- Автокопія: перевірка при старті й щогодини, `setInterval` очищується при unmount. `BackupLock` спільний для ручних і авто копій і відновлення, тож паралельних запусків немає. Помилки йдуть у `autoError`, а не крашать додаток. Є тести з fake timers.
- Ротація: `rotateBackups` за regex `^share-archive-…\.zip$`. Rust `backup_delete` дозволяє лише `share-archive-*.zip` у дозволеній теці. Помилка ротації не скасовує вдалу копію.
- Tauri-шлях: `vault.writeBackup(tauriBackupIo, path)` і `restoreBackupFrom(io, path)` без буферів усього архіву. Mock (`backups: null`) зберігає потік скачування через `zipInMemory` і `BACKUP_LIMIT_APP`.
- Ключі uk і en збігаються. Сирих hex і px немає, `min-h-11`, Tauri API лише в `platform/`, секретів і skip-тестів немає. Зміни тільки в межах scope.

Не перевірено (вимагає Tauri на пристрої, у нотатках виконавця як «Перевірити власнику»): реальні копії та відновлення на ПК і Android, шлях Windows з `\`.
