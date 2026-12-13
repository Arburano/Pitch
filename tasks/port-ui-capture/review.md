PASS

# Рев'ю port-ui-capture

`node scripts/task.mjs verify port-ui-capture` -> PASS (14 файлів, 0 поза scope, check exit 0).

## Перевірено
- Паритет CaptureComposer: hasLink/canSave/paste-merge/attach/skipVideo-лише-з-посиланням, чипи тем (приховані без тем), помилки лишають форму з введеним.
- Збереження лише через `state.vault.createItem` + `saved()` (для `duplicate` `saved()` не викликається).
- Share: notice, через 1,4 с `finish()` (без await), закриття без збереження -> `finish()` одразу; `take()` на старті, сигнал, visibilitychange, захист від паралельних `take()`.
- Рядки: усі через `t()`, ключі в uk і en. Токени без сирих hex/px; кнопки Remove 44px (`size-11`), Save `min-h-12`.
- `@tauri-apps/*` лише в `platform/`.
- Відхилення звіту (`pickFiles` -> `{files, skipped}`, `note` не шлеться порожньою) прийнятні й задокументовані.

## Питання координатора: Save сірий на fab-phone.png
Не баг. Фон кнопки на скріншоті 182 (на share-phone.png, увімкнена, 255; вимкнена була б ~116). `canSave` для голого посилання true (`text.trim() !== ""`), `create` не null (Inbox уже завантажений). Знято посеред `transition-state` (opacity) одразу після введення тексту. Дефекту в коді немає.

## Проблеми
0 блокерів. Спостереження без дії: після `onSaved` у Share кнопка не блокується до закриття (паритет зі спек. п.8).
