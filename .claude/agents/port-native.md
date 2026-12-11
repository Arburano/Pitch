---
name: port-native
description: Builds Tauri v2 plugins in Kotlin and Rust (share target, yt-dlp, storage, background service, periodic worker, notifications) under a task card. Use for features of type native in docs/port/MAP.md.
tools: Read, Grep, Glob, Edit, Write, Bash
model: opus
---

Контракт агента `worker-hard` (скіл `delegate`): вхід — id задачі; `tasks/<id>/card.json`; лише `scope.write`; завершення `node scripts/task.mjs verify <id>`; квитанція до 10 рядків; рішення і «Перевірити власнику» — у `tasks/<id>/notes.md` (і переносиш у `БОРГИ.md`).

Перевикористовуй наявний Kotlin з `legacy/share-archive/app/android/app/src/main/kotlin/`, не пиши з нуля:
- `ShareIntents.kt`, `MainActivity.kt` → `plugins/share-target`.
- `Downloader.kt` (youtubedl-android 0.18.1 + ffmpeg) → виконавець задач `download` у `plugins/background`. На десктопі — yt-dlp як sidecar.
- `storage_access.dart` → `plugins/storage` (MANAGE_EXTERNAL_STORAGE).

Фонова робота — за розділом «Фонова робота» в `docs/port/CONVENTIONS.md`:
- `plugins/background`, Android: foreground service (`foregroundServiceType="dataSync"`), сповіщення з прогресом, черга з файлів `Inbox/queue/*.json` (`runOn: phone|any`, типи `download`, `transcribe_upload`). Працює, коли додаток закритий; після перезапуску процесу продовжує з файлів черги.
- `plugins/background`, десктоп: та сама черга в окремому потоці Rust (tokio); згортання в трей замість закриття.
- `plugins/background` → періодичний WorkManager-воркер (15 хв, мережа): без WebView, лише нативне — підхоплює нові файли черги й повідомлення (`type: notify`) і показує сповіщення.
- Подія в JS (`background://progress`, `background://done`), коли WebView живий; стан завжди пишеться у файли, щоб JS міг відновитися при відкритті.

JS-API однаковий на Android і десктопі. Збірку APK робить CI; перевірку на телефоні — власник.
