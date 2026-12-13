# ui-trash-backup: кошик, резервні копії, .stignore, рядки «Storage / Sync / Backups»

Джерело: `/home/user/Share-Archive/app/lib/features/settings/{trash_screen,settings_screen,settings_state}.dart`, `app/lib/vault/archive_tools.dart`, `app/lib/vault/vault.dart` (рядки 456–530), `app/lib/features/common/providers.dart` (trashProvider, vaultProvider), тести `app/test/archive_tools_test.dart`, `app/test/vault_test.dart`.

## Призначення

Екран кошика (відновити / видалити остаточно / очистити), створення і відновлення zip-бекапу `Inbox/`, запис `.stignore` для Syncthing, зміна теки архіву та рядок «Цей пристрій» у налаштуваннях.

## Екрани і дії

### Кошик (`/settings/trash`)

- AppBar: «Trash». Дія «Empty trash» (червона) лише коли список не порожній.
- Порожньо: EmptyState «Trash is empty» / «Deleted items stay here for 30 days before they are removed for good.»
- Рядок: іконка типу (20 px), заголовок = `title ?? перший рядок preview` (max 2 рядки), підпис «Deleted {date}» з `item.json.deletedAt`, якщо парситься.
- «Restore» (стрілка-назад): відновлює, snackbar «Restored», перечитати список і `itemsProvider`.
- «Delete for good» (червона ×): видаляє **без діалогу**, без snackbar.
- «Empty trash»: діалог «Delete everything in the trash?» / «These items and their files are deleted for good.», кнопки «Cancel» і «Empty trash». Підтвердження → `emptyTrash()` без `olderThan`.
- Стани: loading (`LoadingState`), error (`ErrorState('$error')`).

### Налаштування, розділ «Storage»

- Рядок «Archive folder» (підзаголовок = шлях `Inbox/`). Тап → bottom sheet: «Use Documents/ShareArchive» (`StorageAccess.defaultSharedPath()`) або «Choose another folder».
- Якщо `inboxPath == null`: нотатка «Inside the app. Removed if the app is uninstalled, not visible to Syncthing.»
- Порядок: дозвіл (`ensureSharedAccess`) → ні: «Allow access to all files so the archive can live in a shared folder.» → запис (`isWritable`) → ні: «This folder cannot be written to. Choose another one.» → якщо шлях інший: `mergeInto(поточна, нова)` (копіює, стару теку не чіпає) → зберегти шлях → «Archive folder changed. {count} items copied.» (count = скопійовані теки запису).

### Розділ «Sync»

- Нотатка: «Devices sync the archive folder directly with Syncthing — no server. Point Syncthing at the archive folder on each device.»
- Рядок «This device: {kind}»: `phone` на Android, `computer` на ПК. Без дії.
- «Write .stignore» (вимкнено, якщо `Inbox` недоступний) → перезаписує `Inbox/.stignore`, snackbar «.stignore written».

### Розділ «Backups» (Pitch: політика бекапу пристрою)

Політика — `BackupPolicy` з `packages/vault` у localStorage (`archive.backup`, читається `parseBackupPolicy`, тож старий чи частковий JSON дає типові значення). Ніколи не в `Inbox/`. Контракт — `docs/port/DECISIONS.md`, «Налаштування бекапу». Код: `apps/archive/src/features/settings/BackupSettings.tsx`, `BackupTopicsScreen.tsx`, `backupView.ts`, `apps/archive/src/shared/backup.ts`.

Рядки розділу (стиль `Row` / `SwitchRow`, значення праворуч, варіанти — в аркуші `Sheet`):

- **Тека для копій** — типово `Documents/ShareArchive/Backups`; тап → вибір теки → `allow_backup_dir` (Rust) → `policy.folder`. Рядок «Типова тека для копій» скидає вибір. У браузері (mock) — лише підпис «копія скачується файлом».
- **Автоматичні копії** (перемикач) і **Як часто**: щодня / раз на 3 дні / тиждень / 30 днів (`every`), неактивний, коли автокопії вимкнено.
- **Скільки копій зберігати**: 1 / 3 / 5 / 10 / усі (`keep`).
- **Найбільший розмір копії**: 250 МБ, 500 МБ, 1, 2, 5, 10 ГБ або без ліміту (`maxBytes`).
- **Теми в копії** → окремий екран `#/settings/backup-topics`; значення — «Усі повністю» або «Налаштовано: N».
- **Остання копія** — відносний час (`Intl.RelativeTimeFormat`) або «Ще не було»; підпис — оцінка наступної копії з `vault.planBackup` і для кожної теми, з якої щось не ввійде, — кількість записів і байти. Якщо план більший за `maxBytes` — червоне попередження з розміром і лімітом.
- **Створити копію** — у Tauri: потоково через Rust (`backup_write_zip`) у `<тека>/share-archive-YYYYMMDD-HHmmss.zip` (як у CLI), прогрес у підписі рядка (відсоток за кількістю файлів, подія `backup-progress`), далі ротація `rotateBackups(backup_list_dir, keep)` + `backup_delete`, запис `lastBackupAt`. Повідомлення: «Копію збережено» або «…Старих копій видалено: N». Завелика копія → нічого не пишеться, текст із розміром і лімітом. Ліміту 500 МБ у пам'яті в Tauri більше немає. У браузері — як раніше: zip у пам'яті (за тією ж політикою, `BACKUP_LIMIT_APP`) → скачування.
- **Відновити з копії** — у Tauri: діалог вибору `.zip` (шлях; плагін діалогу додає файл у fs-scope) → `vault.restoreBackupFrom(tauriBackupIo, шлях)`, без читання в пам'ять. У браузері — байти через `restoreBackup`. Повідомлення ті самі («У цій копії немає нічого нового» / «Відновлено 1 запис» / «Відновлено записів: N»).
- Копія й відновлення йдуть по одному (`BackupLock`): друга дія під час першої → «Копія чи відновлення вже йде».

**Автокопія** (`startAutoBackup`): запускається з `ArchiveProvider` (`shared/data.tsx`) після відкриття архіву (лише Tauri) і перевіряє `shouldRunAuto(policy, now)` = `auto && isBackupDue(lastBackupAt, every)` одразу й щогодини, поки додаток відкритий; таймер знімається при демонтажі. Дві копії одночасно не йдуть. Помилка не ламає додаток — тихий червоний рядок «Остання автокопія не вдалася: …» у розділі, після вдалої копії зникає. Фонової копії без відкритого додатка немає (ПК — `life inbox backup --auto` у планувальнику; Android — чекає `bg-worker`).

**Екран «Теми в копії»**: примітка (записи теми — від нових до старих, доки вміщаються в ліміт; теми, джерела, дошки — завжди). Для кожної теми (за назвою, разом з архівними) і «Без теми» (`NO_TOPIC`, останньою) — розділ із підписом «У копії X з Y» (розмір за тим самим планом, що й справжня копія; тема рахується за основною або першою) і рядками: **Брати в копію** (перемикач), **Ліміт теми** (без ліміту, 50, 100, 250, 500 МБ, 1, 2, 5 ГБ), **За який час** (увесь час, 7, 30, 90, 365 днів). Ліміт і період неактивні, коли тему не беруть. Правило, що збіглося з типовим (брати, без ліміту, увесь час), прибирається з `policy.topics`.

Flutter-версія (джерело): один zip усього `Inbox/` через «зберегти як» (`share-archive-YYYYMMDD-HHmm.zip`), без політики й автокопій; «Restore from backup» → вибір `.zip` → `restoreBackup`.

### Розділ «Trash» у налаштуваннях

- «Trash», підзаголовок «Deleted items are kept for 30 days», значення = кількість у кошику, тап → `/settings/trash`.

## Що записується на диск

- `Inbox/.stignore` (перезаписується без питань).
- Zip: усі **файли** `Inbox/` рекурсивно (без симлінків), крім імен, що закінчуються на `.tmp`. Шляхи в zip — відносні до `Inbox/`, posix-роздільники. Верхні теки: `items/YYYY/MM/<id>/…`, `trash/<id>/…`, `projects/*.json`. Файли `.cache`, `.partial`, `.stignore` **не виключаються** (виключається лише суфікс `.tmp`).
- Restore: zip розпаковується у тимчасову теку, далі `mergeInto` у `Inbox/`. Існуючі файли не перезаписуються.
- Soft delete: `deletedAt` = now (UTC ISO), тека переноситься в `trash/<id>`. Restore: тека переноситься в `items/YYYY/MM/<id>` за `createdAt` (UTC), `deletedAt` = null.
- Остаточне видалення: `rm -r trash/<id>`.

## Правила злиття (restore / переїзд теки)

`mergeInto(from, to)`:

1. Для секцій `items` і `trash`: кожен `item.json` у `from` → його тека (відносний шлях `rel`).
2. Пропуск, якщо в `to` є тека з тим самим `rel` **або** запис з тим самим `id` є в `to/items/**` чи `to/trash/<id>`. Зіставлення за id.
3. Інакше — копіювання дерева теки (без `.tmp`), лічильник +1.
4. `projects/`: файл копіюється лише якщо `to/projects/<basename>` відсутній (зіставлення за іменем файлу, не за id).
5. Повертає кількість скопійованих тек запису.

Розпізнавання zip: якщо в корені немає `items/` і `projects/`, береться `Inbox/` усередині архіву. Якщо і там немає — `FormatException('This file is not a Share Archive backup.')`.

## Правила кошика

- `listTrash`: лише теки з `item.json`, сортування за `deletedAt` від новіших.
- `restoreItem`: немає `trash/<id>/item.json` → `StateError('Item {id} is not in the trash')`.
- `emptyTrash(olderThan?)`: без аргументу — все; з `olderThan` — лише записи з `deletedAt` **строго раніше** `olderThan`. Повертає кількість.
- `purgeExpiredTrash(days = 30)` = `emptyTrash(olderThan: now − 30 днів)`. Викликається при створенні `vaultProvider` у фоні, помилки ковтаються (→ 0). Очистка відбувається при доступі до vault, не за таймером.

## Ресурси Dart-тестів → фікстури

- `trash: list, restore, purge expired`: create a, b; delete a; now+10d; delete b → listTrash = [b, a]; restore b → live = [b], deleted=false; now+25d → purgeExpiredTrash = 1; listTrash порожній.
- `backup round-trip restores only missing items and topics`: create kept, lost; createProject «Ideas»; backup; видалити папку lost і `projects/ideas.json` → restore = 1; обидва id присутні; проєкт «Ideas»; повторний restore = 0.
- `rejects a zip that is not a backup` → FormatException.
- `moving the archive copies items into the new folder`: isWritable = true; mergeInto = 2; джерело лишається з 2.
- `writes .stignore`: файл містить `*.tmp`.
- `backupName`: префікс `share-archive-20261206-`.

## Рядки UI (en, точні)

Ключі й переклади — у `app/lib/l10n/app_en.arb` (шаблон) і `app_uk.arb`. Точні англійські значення — у фікстурі `uiStrings.en`. Для Pitch — `en.ts` / `uk.ts` з тими самими ключами.

## Вміст .stignore (точно)

```
// Share Archive: local caches and temporary files
.cache
*.tmp
*.partial
```

Завершальний `\n`. Dart multi-line `'''`: чи відкидається перший `\n` після відкриття — перевірити (див. ризики).

## Крайові випадки

- Soft delete оновлює `deletedAt` і переносить теку; видалення з кошика — `rm -r`, без undo.
- Restore переносить запис у `items/YYYY/MM` за `createdAt` (UTC), не за датою видалення.
- Backup-запис з id, що вже є в `items/` або `trash/`, пропускається.
- Проєкт відновлюється за іменем файлу; однаковий id з іншим іменем дасть дубль.
- Zip без `items/` і `projects/` → помилка, нічого не змінено.
- Скасування «Create backup» — тиха відміна.
- Зміна теки на ту саму — копіювання не відбувається.
- Не-writable тека → повідомлення, шлях не змінюється.

## Залежності від інших фіч

- `ui-shell` (маршрути `/settings`, `/settings/trash`, каркас і i18n).
- Vault записів (`packages/vault`): `listTrash`, `restoreItem`, `purgeItem`, `emptyTrash`, `purgeExpiredTrash` (сигнатури в `packages/vault/src/vault.ts`).
- Списки записів і проєктів (інвалідація після restore).

## Що НЕ можна перенести 1:1 і чому

- **SAF / `content://` URI** (`StorageAccess`, `uriToPath`, `ensureSharedAccess`, `pickFolder`): Android-специфічно. У Tauri — `tauri-plugin-dialog` + `tauri-plugin-fs` зі scope `Documents/ShareArchive/**`.
- **`FilePicker` save/pick**: замінюються діалогами Tauri; потік пишеться через fs-плагін або Rust.
- **ZIP**: пакет `archive` (Dart). У TS — зі стримінгом (наприклад `fflate`) через Rust-команду для великих архівів.
- **`Platform.isAndroid`**: береться з `platform`-адаптера.
- **`dateLabelOf`**: формат дат — з i18n `ui-shell`; тестами не зафіксовано.
- **Syncthing**: зовнішній процес; фіча лише пише `.stignore`.
- **Snackbar**: у Pitch — тост/Sheet за правилами UI.

## Ризики і знахідки з коду

- Видалення одного запису з кошика без підтвердження — ризик втрати даних (рішення власника).
- Помилки restore/backup показують `'$e'` (Dart `toString`, напр. `FormatException: This file is not a Share Archive backup.`) — технічний англійський текст у UI.
- `createBackup` не виключає `.cache`/`.partial`, хоча `.stignore` їх ігнорує.
- `mergeInto` копіює `projects/*.json` без перевірки id — дублі можливі.
- `purgeExpiredTrash` ковтає помилки (`catchError → 0`).
- Тести не покривають: restore запису, що в кошику у бекапі; межу 30 днів (==); `emptyTrash` без `olderThan`; `.stignore` точно (лише `contains('*.tmp')`).
- `deletedAt` — поле схеми `item.json`; зберегти формат (UTC ISO).
