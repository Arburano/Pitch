# backup-native — рішення

- `zip` 4.6.1 (новіші вимагають Rust > 1.80, rust-version крейту), лише `deflate-flate2-zlib-rs`; dev-dep `tempfile`.
- Дозволений корінь: тека з `allow_inbox` (тепер зберігається в `backup::Allowed`) **або** типова `$DOCUMENT/ShareArchive/Inbox` (для неї `allow_inbox` не викликається).
- Теки копій: `$DOCUMENT/ShareArchive/Backups` (створюється при першому `writeZip`) + `allow_backup_dir`. Тека копій не може бути в теці архіву (перевіряється і при записі — якщо потім обрали іншу теку архіву).
- `writeZip`: `dest` — `.zip` у дозволеній теці; наявний файл з тією ж назвою замінюється (save-as уже спитав), паралельний запис того ж файлу відхиляється (`create_new` на `.partial`).
- `listZip`/`extractZip`: zip у дозволеній теці копій **або** файл, який діалог додав у fs-scope (`fs_scope().is_allowed`) — тож відновлення з довільного zip після `dialog.open` працює без `allow_backup_dir`.
- `extractZip`: наявні файли **пропускаються** (не помилка), застарілий `name.partial` видаляється; відсутня назва в zip чи небезпечний шлях — помилка.
- Прогрес: `backup-progress {id, done, total}`, одиниця — **файли**; `id` дозволяє кілька операцій одночасно. `extractZip` без прогресу (інтерфейс не має колбека).
- TS: `tauriBackupIo` + окремі `allowBackupDir`, `listBackupDir`, `deleteBackup`. `index.ts` не чіпав — підключає оркестратор.
- Capabilities не змінювались: власні команди застосунку не потребують дозволів, fs-scope не розширено.

## Перевірити власнику (перенести в БОРГИ.md — файл поза scope)
- Android: `dialog.open` повертає `content://` URI — `listZip`/`extractZip` з таким шляхом не відкриються (потрібен шлях файлу або копіювання в Backups).
- Android: чи `documentDir` + `ShareArchive/Backups` доступна для запису (MANAGE_EXTERNAL_STORAGE / plugins/storage).
- Windows: копія 1+ ГБ і відновлення з неї в іншу теку.

## Після рев'ю
- minor 2: `write_zip` видаляє застарілий `dest.partial` (лише звичайний файл) перед записом.
- minor 4: `readable_zip` → `scoped_zip`: fs-scope перевіряється за канонічним шляхом (посилання за межі scope відхиляється).
- minor 1 і 3 лишаються задокументованими рішеннями (див. вище).

## Друге доопрацювання
- `extractZip(path, root, names, stripPrefix?)`: кожна назва має починатися з префікса, інакше помилка; повна назва й залишок після префікса проходять `rel_path`, далі ті самі `ensure_parent`/`create_new`/`.partial`.
- `writeZip` більше не замінює наявний `dest` (перевірка до запису і перед rename) — це скасовує попереднє рішення «save-as замінює» і закриває minor 1 рев'ю.
