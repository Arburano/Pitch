# Звіт: port-ui-capture

## Що зроблено

- `features/capture/captureModel.ts` — чиста логіка (hasLink, canSave, mergePaste, attachOutcome, buildInput, draftFromShare, topicChips, saveNotice) і `captureModel.test.ts` за `docs/port/fixtures/ui-capture.json`.
- `CaptureForm.tsx` у стилі списків налаштувань: текст, Вставити, Додати файли (лише де є `pickFiles`), рядки файлів з «Прибрати», нотатка, перемикач «Не скачувати відео» (лише з посиланням), чипи тем, «Зберегти» зі станом збереження; помилки лишають форму відкритою. Тест розмітки `CaptureForm.test.tsx`.
- `CaptureSheet` (FAB, з фокусом) і `ShareSheet` (з payload, без фокусу; після збереження сповіщення, через 1,4 с `finish()`; закриття без збереження — `finish()` одразу).
- `platform/shareTarget.ts` + `ArchivePlatform.share` і `pickFiles` (Tauri-адаптер плагіна `share-target`: `take`, `finish`, `register_listener` з `Channel`); `useIncomingShare`: `take()` на старті, сигнал, `visibilitychange`, захист від паралельних `take()`.
- Mock: `window.__mockShare(...)`, вибір файлів через `<input type=file>` у пам'ять.
- `shared/Notice.tsx` (Notice + NoticeBar), реекспорт з `news/useSave.tsx`; сповіщення 4 с в `App.tsx`; рядки uk/en.
- Скріншоти (390×844, 844×390, 1440×900): `/tmp/claude-0/s/194254705858/scratchpad/capture/`.

## Відхилення від картки

- `pickFiles` повертає `{ files, skipped }`, а не `CaptureFile[]` (потрібно для помилки «файли не прочитано»); тип `PickedFile` має `size`.
- Фікстури `composer.captureInput` з `note: "   "`/`""`: у TS `note` не передається (за карткою); у тесті це явно перевірено.
- Фікстури UI-лише (без юніт-тесту): initialState/autofocus, saveError (текст збирає `t()`), sheet.saveResult/share.afterSave/share.cancel (таймери й `finish()`), vault.createItem (належить vault).

## Що не зроблено / ризики

- Не перевірено на Android і з реальним плагіном (`port-share-target` будується паралельно); поведінка клавіатури — на vaul без власного коду.
- Новий Share замінює той, що на екрані (черги немає).

## Як перевірити вручну

`cd apps/archive && pnpm exec vite --port 4332`; у консолі браузера `__mockShare({ text: "https://example.com", files: [{ name: "a.txt" }] })`; FAB «+» на «Вхідних».

## Питання до оркестратора

немає
