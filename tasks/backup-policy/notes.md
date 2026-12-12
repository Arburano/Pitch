# backup-policy — нотатки

## Рішення

- `packages/vault` отримав залежність `zod` (^4.6.7, уже є в робочому просторі): `backupPolicySchema` з `.catch` на кожному полі, тож `parseBackupPolicy` ніколи не кидає на старому/частковому JSON.
- Типова політика: `auto: false`, `every: "7d"`, `keep: 5`, `maxBytes: null`, `topics: {}`, `folder` не задано (платформа підставляє `Documents/ShareArchive/Backups`). Рішення власника типових значень не фіксує.
- Запис у кількох темах рахується в ліміт основної теми, якщо вона його бере; якщо основна його не бере (виключена або поза періодом) — у ліміт першої теми, що бере. Теми, яких немає в `projects/`, ігноруються; без жодної відомої теми — `__none__`.
- Ліміт теми — суворий зріз: щойно черговий (від нових до старих) запис не вміщається, старіші записи теми теж не беруться (за текстом рішення «старіші за ліміт не потрапляють»).
- `skipped` у плані враховує всі не взяті записи (виключені, поза періодом, понад ліміт) за темою, в яку вони рахуються.
- Завжди в копії: усе поза `items/` — `projects/`, `sources/`, `boards/`, `trash/` (як і раніше за специфікацією), `.stignore`, `proposals/`; а також теки в `items/`, яких немає серед живих записів (зламаний `item.json`), щоб нічого не губити.
- Інтерфейс `BackupIo` розширено (узгоджено з Rust): `extractZip(path, root, names, stripPrefix?)` — `names` це імена записів zip як у `listZip`, кожен пишеться в `root/(name без stripPrefix)`. Відновлення: `listZip` → корінь копії за `zipRootDetection` (верхній рівень або `Inbox/`) → рішення «лише відсутнє» на шляхах без префікса (zip-slip, `.tmp`/`.partial`/`.cache/` — після зняття префікса) → `extractZip(..., обрані імена з префіксом, префікс)` прямо в `Inbox/`, без тимчасової теки. Усі IO пишуть кожен файл через `<file>.partial` (create_new) → перенесення й мовчки пропускають наявні; Node переносить через hard link (EEXIST = пропуск, без TOCTOU), на ФС без link — перевірка + rename. Запис/тема з `id`, що вже є під іншою текою/іменем, видаляється одразу після розпакування (лише щойно створене).
- `nodeBackupIo.extractZip` перевіряє CRC-32 (`node:zlib` `crc32`); при розбіжності файл не з'являється, `.partial` видаляється, кидається помилка.
- `writeZip` (Node і пам'ять) не перезаписує наявний zip — `BackupExistsError`. CLI називає копії `share-archive-YYYYMMDD-HHmmss.zip` (`backupName(now, { seconds: true })`); `backupName(now)` без опції лишився `…-HHmm.zip` за фікстурою `ui-trash-backup.json` (ним користується «зберегти як» у додатку). `rotateBackups` розуміє обидва формати.
- CLI `savePolicy` зливає політику з наявним розділом `backup`, тож невідомі ключі зберігаються.
- Спільний шлях (`writeBackup`, `restoreBackupWith`, `Vault.writeBackup/restoreBackupFrom`) без жорсткого ліміту 500 МБ; ліміт — лише `policy.maxBytes` і власний ліміт `memoryBackupIo` (типово `BACKUP_LIMIT_APP`). Старі `createBackup`/`restoreBackup` (у пам'яті) лишились для `apps/archive`, поки той не перейде на Rust IO.
- `nodeBackupIo`: запис — потоковий fflate `Zip` (`ZipDeflate`/`ZipPassThrough` для стиснених форматів) у `<dest>.partial` з backpressure, потім rename. Читання — не через fflate `Unzip` (його потокове розпізнавання stored-записів із data descriptor ненадійне), а через центральний каталог (з Zip64) + потоковий fflate `Inflate` для кожного обраного запису. CRC при розпакуванні не перевіряється.
- CLI `inbox.backup --auto`: якщо `backup.auto` вимкнено — пропуск; не настав час — пропуск; інакше копія в `--path`/`backup.folder`/типову теку, ротація `share-archive-*.zip`, `lastBackupAt` записується в `config.json` (інші поля зберігаються). `lastBackupAt` оновлюється й після ручної копії.
- `InboxCtx.backup?: BackupHost` (`io`, `loadPolicy`, `savePolicy`, `defaultFolder`); без нього команди працюють як раніше — копія в пам'яті з типовою політикою.

## Перевірити власнику

- `life inbox backup --auto --yes` у Windows Task Scheduler / cron на реальному ПК (шлях до репозиторію в одному рядку AGENTS.md — приклад).
- Копія > 4 ГБ (Zip64 у fflate-записі й у читанні центрального каталогу) на реальному архіві; сумісність zip, записаного Rust-командою, з `nodeBackupIo` і навпаки.
