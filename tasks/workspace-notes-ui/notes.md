# workspace-notes-ui — нотатки виконавця

## Рішення

1. **markdown-it 15 (MIT) для читання.** Розбір у токени (`html: false` — сирий HTML лишається
   текстом), React-елементи будуються з токенів (`features/notes/Markdown.tsx`), без
   `dangerouslySetInnerHTML`, тож DOMPurify не потрібен. Посилання — лише `http(s):`/`mailto:`,
   `target=_blank rel="noopener noreferrer"`; зовнішні картинки не вантажаться (показуються як
   посилання — без трекінгу). Розширення — власні правила: `[[…]]`/`![[…]]` (через
   `parseLinkInner` модуля), `#теги` (те саме правило, що в `extractInlineTags`), чекбокси
   `- [ ]`. Залежності markdown-it: entities, linkify-it, mdurl, punycode.js, uc.micro, argparse
   (CLI) — усі MIT/BSD-2/Python-2.0-сумісні. Чому не `@lezer/markdown` з редактора: дерево
   лезера — для підсвітки, рендер з нього (екранування, сутності, посилання) довелося б писати самим.
2. **CodeMirror 6 (MIT):** `@codemirror/{state,view,commands,language,lang-markdown,autocomplete}`
   + `@lezer/highlight`. Чанк `CodeEditor` вантажиться лише в режимі «Редагувати» (`React.lazy`);
   ~548 КБ (190 КБ gzip), бо `lang-markdown` тягне `lang-html`/css/js для вбудованого HTML.
   Тема й підсвітка — CSS-змінні токенів (`index.css`, `.cm-md-*`).
3. **Редагується лише тіло нотатки.** Front matter веде модуль (`created/updated/tags/pinned`),
   `notes.update {path, body, baseUpdated}`; теги додаються `#тегами` в тексті. Так автозбереження
   не ламає YAML, а `baseUpdated` ловить зміни з іншої вкладки/пристрою (`conflict` → «Зберегти мою
   версію» / «Взяти версію з файлу»). Макет 10 показує YAML у редакторі — свідомо відхилено.
4. **Платформа:** `WorkspacePlatform.openNotes(): { fs, root, readOnly, flush }`. Mock —
   `MemoryFs` у `createPersistedVault` (`platform/notesPersist.ts`): знімок `{version:1, files,
   dirs}` в тому ж IndexedDB (`lifeos-workspace`, ключ `notes.vault`), збереження через 150 мс і
   на `pagehide`; Web Lock один на сторінку для бази й сховища (друга вкладка — лише читання).
   Чужий знімок — виняток, а не «порожнє сховище». Демо-сховище (`shared/demoNotes.ts`) пишеться
   лише в порожнє.
5. **Команди нотаток — окремий `Registry(notesCommands)`** у `shared/data.tsx`; `invoke("notes.*")`
   чекає відкриття сховища. Помилка сховища не ламає задачі — лише виклики `notes.*` (повтор
   відкриває знову).
6. **Маршрути:** `#/notes`, `#/notes/folder/<тека>`, `#/notes/note/<шлях>`, `#/notes/edit/<шлях>`,
   `#/notes/search?q=&tag=`, `#/notes/trash`. Перемикач Перегляд/Редагувати замінює запис історії.
7. **Демо-проєкти:** `notesFolder` задано явно (Minecraft Rust → «Minecraft Rust», Ремонт кімнати →
   «Ремонт», Англійська B2 → «Навчання»); решта без папки — щоб було видно «Створити папку».
   Демо-задачі «Генерація чанків…» і «Серіалізація світу…» мають `links` на нотатки. Уже засіяні
   бази в браузері цього не отримають (маркер сіду).
8. **Повʼязані задачі** нотатки — відкриті задачі, у `links_json` яких `{kind:"note", ref:<шлях>}`.
   **Рев'ю 1:** нова команда `ws.task.relink {from, to, prefix?}` (modules/workspace, `mutates: true`,
   через репозиторій — rev/outbox, і закриті задачі теж; точний шлях або вміст теки `from/`; `to: ""`
   лише з `prefix` — тека перенесена в корінь; назва посилання, що дорівнювала старій назві файлу,
   іде за файлом). Хост (`shared/data.tsx` + `shared/relink.ts`) викликає її після успішних
   `notes.rename`, `notes.move`, `notes.folder.rename`, `notes.folder.delete {moveToParent}`.
   Транзакції немає (у `createRepository` її API немає) — оновлення по рядку, як у `ws.task.move`.
   Відоме обмеження: при `folder.delete moveToParent` нотатки, перейменовані через колізію
   (` 2`), не перепривʼязуються. Надійніше в майбутньому — стабільний id нотатки у front matter (ADR).
10. **Автозбереження (рев'ю 1):** `shared/autosave.ts` — `Autosaver` з однією чергою записів
    (`queue = queue.then(drain)`, `drain` — цикл, поки є новий текст), кожен запис бере `updated`
    попереднього, однаковий текст не пишеться; помилка → видима плашка з «Повторити», конфлікт → «Зберегти
    мою версію / Взяти версію з файлу». Редактори реєструються в `NotesProvider` (`PendingSaves`):
    перейменувати / перемістити / видалити (з будь-якого місця, зокрема «⋯» під час редагування на ПК),
    вихід із редактора й «Перегляд» спершу чекають запису; не вдалось — тост «дію не виконано» з
    «Повторити». Після перейменування / переміщення маршрут іде за нотаткою (зберігаючи режим
    редагування), редактор перемонтовується з новим шляхом (key = шлях).
9. Тост отримав необовʼязкову дію (`NoticeBar.action`, «Скасувати» живе 6 с); `Fab` — `icon`.
   `returnFocus`/`activeElement` винесено з `App.tsx` у `shared/focus.ts`.

## Перевірити власнику

- Справжній Android: панель інструментів редактора над клавіатурою (`visualViewport`), автокапіталізація
  й підказка `[[` у CodeMirror на Gboard/SwiftKey (IME-введення).
- Tauri-адаптер ФС для нотаток (W6) — у браузері лише `MemoryFs` + IndexedDB.
- Великий справжній Obsidian-vault: швидкість дерева й пошуку в UI.
