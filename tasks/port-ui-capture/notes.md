# Нотатки: port-ui-capture

## Рішення

- Один `CaptureForm` (чисті пропси: `projects`, `create`, `pickFiles`) і дві оболонки в `CaptureSheet.tsx`: `CaptureSheet` (FAB) та `ShareSheet`. Share — стан застосунку (`useIncomingShare` в `App.tsx`), не маршрут.
- Новий Share, поки відкрита інша шторка: шторку з FAB закриваємо, попередній незбережений Share замінюється новим (перемонтування за `key`). Черги немає — legacy теж не гарантував порядок.
- `note` не передається, якщо порожня або з пробілів (legacy шле `""`); `projectId`/`skipVideo` також пропускаються, коли не задані.
- `pickFiles` повертає `{ files, skipped }`, щоб форма могла показати «Деякі файли не вдалося прочитати».
- `capture.duplicate` в en змінено на «Already in the archive», `capture.tooltip` — на рядок зі специфікації.
- Mock: `window.__mockShare({ text, subject, files: [{ name, content }] })` (лише mock-платформа); `finish()` пише в консоль.

## Перевірити власнику

- Android: Share з іншого додатка (холодний і теплий старт), повернення в додаток-джерело після «Збережено», закриття X без збереження.
- Дотик: клавіатура не перекриває кнопку «Зберегти» (vaul/`dvh` без окремого visualViewport-коду).
- Плагін `share-target` (задача port-share-target): збіг назв команд `take`/`finish`/`register_listener`/`remove_listener`.
- На ПК «Додати файли» (діалог Tauri) з реальними файлами.
