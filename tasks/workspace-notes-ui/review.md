FAIL

Перевірено: `node scripts/task.mjs verify workspace-notes-ui` PASS, `pnpm lint` 0. Markdown-безпека, персистенція сховища, lazy-чанк і візуал (compact/landscape/expanded) — без зауважень. Проблеми нижче — у автозбереженні та посиланнях задач.

## Проблеми (3)

1. apps/workspace/src/features/notes/NotesScreen.tsx:1013,1048,1064 + NotesSheets.tsx:80-105,191,404 + NoteParts.tsx:396-456 — rename/move/delete з меню ⋯ під час редагування (ПК) не роблять `save.flush()` перед командою; `editBase` і `useAutosave(path)` лишаються зі старим шляхом. Незбережений текст (до 800 мс) пишеться в `notes.update` на вже неіснуючий шлях (помилка тільки в console, `alive=false` — користувач нічого не бачить) і втрачається. Відтворити: ПК, Редагувати, ввести текст, одразу ⋯ → Перейменувати/Видалити → підтвердити; перезавантажити — тексту немає. Виправлення: flush перед `mutate` rename/move/delete (передавати `flush` у NotesActions або блокувати пункти меню в режимі редагування), після rename/move перемонтовувати редактор з новим шляхом (key=path).

2. apps/workspace/src/features/notes/NoteParts.tsx:396-427 (`flush`) — гонка автозбереження. Два виклики flush під час одного запису (таймер + Ctrl+S/pagehide/розмонтування) обидва чекають `running.current`, обидва читають `pending` ≠ null і запускають два `notes.update` з тим самим `baseUpdated` → другий отримує хибний `conflict`. Також `running.current = null` (рядок ~426) стирає чужий новіший job. Відтворити: unit-тест на useAutosave: change(), flush() і flush() одночасно з повільним mutate; другий виклик має конфліктувати. Виправлення: серіалізувати в чергу (`running.current = running.current.then(job)`) або цикл `while (pending !== null)` у одному виконавці; скидати `running` лише якщо він ще власний. Тестів на useAutosave немає — додати (typing під час in-flight, перемикання нотатки).

3. (Відомий пропуск, блокер для цілісності) apps/workspace/src/shared/data.tsx (`notesInvoker`, ~рядок 172) — після `notes.move`/`notes.rename` (і `notes.folder.*`) `links_json` задач із `{kind:"note", ref:<старий шлях>}` не оновлюється, зв'язок мовчки рветься (RelatedTasksSection у NoteParts.tsx:337 фільтрує за `l.ref === note.path`). Відтворити: перейменувати «Формат чанків» → задача «Генерація чанків…» показує «Нотатка недоступна», у нотатці зникає «Пов'язані задачі».

   Пропозиція: (a) нова команда `ws.task.relink {from, to, prefix?: boolean}` у modules/workspace/src/task.ts — в одній транзакції переписує `linksJson` усіх задач (включно із закритими), де `ref === from` (або починається з `from + "/"` для переміщення/перейменування теки), через репозиторій (rev/outbox); повертає кількість; (b) хост в `notesInvoker`/`mutate` після успішних `notes.move`, `notes.rename`, `notes.folder.rename|move` викликає `ws.task.relink` зі старим і новим шляхом (результат notes.* вже містить `path`); `notes.restore` після undo видалення повертає шлях — посилання не чіпали при delete, тож нічого не треба; (c) тест: rename → задача має новий ref; e2e: після rename нотатка показує пов'язану задачу. Довгостроково надійніше — стабільний `id` у front matter нотатки і `ref` за id, але це зміна схеми (ADR + schemaVersion).

## Дрібне, не блокує
- apps/workspace/src/platform/notesPersist.ts:~50 `snapshotOf` обходить ФС з await між файлами — запис під час обходу може дати неузгоджений знімок (dirty ставиться, наступний знімок виправить). Прийнятно.

## Перевірено, ок
- Markdown.tsx: `html:false`, власні правила, `safeHref` тільки http(s)/mailto, `target=_blank rel="noopener noreferrer"`, зовнішні картинки не вантажаться, `dangerouslySetInnerHTML` у src відсутній.
- notesPersist: помилка читання/чужий знімок → виняток, без пересіву; сід лише коли `load()===null`, один `put`; readOnly не пише; Web Lock спільний з SQL; flush на pagehide/visibility.
- CodeEditor — `lazy` лише в режимі редагування; тап-зони touch:h-11/min-h-11/44px; токени, uk+en, loading/empty/error, Sheet + returnFocus; undo видалення (6 с) працює.
