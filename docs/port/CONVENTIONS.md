# Правила перенесення

## Шари

- `packages/*` — чистий TS без React і Tauri. Тут уся логіка, щоб її могли використовувати і UI, і CLI `life`.
- `modules/<name>` — предметна область: таблиці/файли, `commands.ts`, логіка. Без UI.
- `apps/app/src/features/<name>` — тільки екрани, вони викликають команди модуля.
- `apps/app/src/platform/*` — адаптери до Tauri і плагінів (з mock для тестів і браузера).
- `plugins/*` — плагіни Tauri v2 (Kotlin + Rust), однаковий JS-API на Android і десктопі.

## Команди — одна точка для UI, CLI і агента

```ts
export const addItem = defineCommand({
  id: "inbox.add",
  summary: "Save a URL or text to the inbox",
  input: z.object({ url: z.string().url().optional(), text: z.string().optional(), topic: z.string().optional() }),
  output: itemSchema,
  mutates: true,          // агент без --yes лише пропонує зміну
  run: async (input, ctx) => { /* ... */ },
});
```

Реєстр команд генерує:
- CLI: `life inbox add --url … --json`, `life help`, `life help inbox` (агент читає довідку поступово, а не всі схеми одразу);
- інструменти для чату з агентом у самому додатку (function calling);
- виклики з UI.

## Дані

- Inbox: файловий vault, формат = `schemas/*.schema.json`. Синхронізація Syncthing. Не міняти формат, поки живий Flutter-додаток.
- Решта модулів (фінанси, спорт, задачі): SQLite + протокол `packages/sync`.
- Записи агента: `mutates: true` без `--yes` створюють пропозицію (proposal), користувач підтверджує в UI.

## Мережа

Усі HTTP-запити з логіки — через інтерфейс `HttpClient` (`tauri-plugin-http` у додатку, `fetch` у CLI і тестах). Жодних прямих `fetch` з UI до чужих сайтів (CORS).

## Тести

Кожна фіча має parity-тест на `docs/port/fixtures/<id>.json`. Перенесені Dart-тести — у `*.test.ts` поруч із кодом.

## Фонова робота

На Android JS у WebView пригальмовується, коли додаток згорнутий, а потім система може вбити процес. Тому:

| Що | Де виконується | Коли додаток закритий |
|---|---|---|
| Короткі кроки (парсинг сторінки, Gemini, індексація) | TS у WebView | не виконуються; черга доробляє їх при наступному відкритті |
| Завантаження медіа (yt-dlp), відправка аудіо на транскрипцію | `plugins/background`: Android foreground service, на десктопі потік Rust | виконуються, зі сповіщенням про прогрес |
| Перевірка нових задач і повідомлень | WorkManager, раз на ~15 хв (мінімум Android) | виконується без WebView |

Правила:
- Стан фонової задачі — лише у файлі `Inbox/queue/<id>.json` (`pending → claimed → done|failed`). Нативний код і TS читають той самий файл; JS після відкриття відновлює стан із файлів, а не з подій.
- TS ставить задачу через `platform/background.enqueue({ type, itemId, params, runOn })`, нічого не запускає сам.
- Нативний виконавець знає тільки свої типи (`download`, `transcribe_upload`, `notify`); решту ігнорує.
- Результат пишеться в папку запису (`items/.../media/`, `transcript.vtt`), після чого TS-конвеєр підхоплює наступний крок.
- Власнику: вимкнути оптимізацію батареї для додатка (екран у налаштуваннях веде в системне меню). Без цього деякі прошивки вбивають і foreground service.

## Повідомлення від агента

Хаба немає, тож повідомлення йдуть тим самим шляхом, що й дані:

1. Агент на ПК: `life notify send --title "План тренувань змінено" --body "…" --link fitness/plan` → файл `Inbox/queue/<uuidv7>.json` з `type: notify`, `runOn: phone`.
2. Syncthing доставляє файл на телефон (Syncthing-Fork працює у фоні сам).
3. WorkManager-воркер або foreground service бачить файл → локальне сповіщення → `state: done`.
4. Натискання відкриває додаток на `link`; повідомлення лишається в стрічці `ui-messages`.

Агент усередині додатка викликає ту саму команду `notify.send`; сповіщення показується одразу. Затримка з ПК — від секунд (обидва пристрої онлайн, сервіс живий) до ~15 хв (лише воркер).
