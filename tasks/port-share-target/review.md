PASS

# Рев'ю port-share-target (повторне)

`node scripts/task.mjs verify port-share-target`: PASS (3 файли, 0 поза scope, check exit 0). Kotlin не компілювався (немає SDK) — читання проти tauri 2.13.0.

Проблеми 1-3 з першого рев'ю закрито:
- Стан (`pendingIntent`, `seenIntent`, `createdForShare`) — лише під `lock`: `take` забирає й скидає pending атомарно; `onNewIntent`, `queueLaunchIntent` (з `load` і `onResume`) теж беруть `lock`. `current` — `@Volatile`.
- Взаємоблокувань нема: `lock` тримається лише на присвоєння/читання полів. Копіювання файлів (окремий `Thread`), `runOnUiThread`, `trigger`, `host.finish()` / `moveTaskToBack` виконуються поза `lock`. У `finish` короткий `synchronized` береться вже на UI-потоці й нічого не викликає всередині. `newShareDir` (`@Synchronized` на `ShareIntents`) тримається лише на `listFiles/deleteRecursively/mkdirs`, окремий монітор від `lock`, вкладення нема.
- Прибирання кешу: лише теки `<epoch-ms>` старші за 24 год; свіжі й нечислові не чіпаються; унікальність імені при тій самій мілісекунді (`while exists → time++`) — паралельні `take` не змішуються.
- `finish`/`moveTaskToBack` і відповіді `take` — через `onUiThread`, з обходом для завершуваної activity.

Дрібне, не блокує: `seenIntent` тримає Intent до наступної шари (можна обнулити); компіляцію Kotlin, `GeneratedPlugins.kt` і сценарії на пристрої (cold share → save → ще один share) має перевірити власник (notes.md).
