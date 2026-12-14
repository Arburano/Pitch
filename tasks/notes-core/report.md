# notes-core — звіт

**Зроблено:** новий пакет `modules/notes` (`@study/notes-module`): `notesCommands` (22 команди `notes.*`,
`notes.folder.*`, `notes.trash.list`) над `VaultFs` з `@study/vault` (пакет vault не змінювався).

- `src/paths.ts` — нормалізація відносних шляхів (без `..`, абсолютних, NUL), безпечні імена (Windows/Android), колізії ` 2`.
- `src/frontmatter.ts` — строгий парсер/серіалізатор YAML-підмножини; невідоме зберігається байт у байт, порядок ключів незмінний.
- `src/markdown.ts` — `[[посилання]]` (alias, `#heading`, embed, шлях), заголовки, inline-теги поза кодом, прев'ю.
- `src/search.ts` — токенізація uk/en (NFKD, апострофи), інвертований індекс, ранжування назва > заголовок > тіло, префікс останнього слова, уривки ±60 з діапазонами.
- `src/store.ts` — `NotesStore`: індекс у пам'яті з файлів, інкрементне оновлення, `rebuild()`, атомарний запис (tmp + rename), кошик `.trash/`, теки, збереження цілей посилань при rename/move/операціях з теками.
- `src/commands.ts`, `src/context.ts` (`NotesCtx { fs, root, now }`), `README.md` (рішення коротко).
- Тести: 71 (парсери, шляхи/безпека, посилання, кошик, теки, пошук і фільтри, інкрементний індекс, пропозиції агента, `nodeFs` у тимчасовій теці, 2000×2 КБ ≈ 0,6 с).
- `pnpm-lock.yaml` — лише записи нового пакета (`pnpm install --offline`).

**Рішення і «Перевірити власнику»:** `tasks/notes-core/notes.md` (id `notes.*` замість `note.*`/`folders.*`; індекс у пам'яті замість FTS5 — розходиться з PLAN/ECOSYSTEM/SCREENS, оновити при злитті).

**Не зроблено / поза межами:** документи `docs/workspace/*` не змінювались (межі картки); mtime файлів недоступний у `VaultFs`.

## Рев'ю 1 — виправлено всі 10 пунктів (`src/review.test.ts`, тест на кожен)

1. Невдала збірка індексу не кешується; `rebuild()` іде повз `ready()`; нечитні нотатки й недопустимі імена → `skipped` (FlakyFs).
2. LF/CRLF і BOM зберігаються; тіло байт у байт.
3. Теки без урахування регістру: наявний регістр перевикористовується, дублікати `folder.create`/`rename` → `conflict`.
4. `[[B\|x]]` розбирається, потрапляє в backlinks, при rename лишається `\|`.
5. `notes.resolve` → `{path, ambiguous, candidates}`; `get` → `ambiguousLinks`; `delete` → `brokenLinks`, без мовчазного перенаправлення (`[[/x/A]]`, оживає після restore).
6. Запасний шлях запису remove → rename (NoOverwriteFs), вікно задокументовано.
7. Нерозбірний front matter: лишається сирим, тіло редагується, теги/pin → `frontmatter_invalid`.
8. Імена ≤ 200 байтів UTF-8 по кодових точках; `: * ? " < > |` у будь-якому сегменті → `invalid`.
9. Пошук не зливає `й/и`, `ї/і`, `ґ/г`.
10. `folder.delete` не знищує приховане: `hidden_entries` або переносить разом.

Зміни API (для W4b): `notes.resolve`, `notes.delete`, поля `NoteLink`/`NoteDetail`, `rebuild().skipped` — див. notes.md п. 12.
