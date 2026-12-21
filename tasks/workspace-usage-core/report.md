# Звіт: workspace-usage-core

## Що зроблено

- Плагін `plugins/lifeos-usage` (Rust + Kotlin) для сеансів застосунків.
- Локальна таблиця `ws_app_session` (міграція 0012) з ідемпотентним імпортом і терміном зберігання.
- `modules/workspace`: `usage.ts`, `dayReport.ts` (чисті функції), команди `ws.usage.*` і `ws.day.report`.
- Приватність: `"ws.usage."` у `DEFAULT_POLICY.deny` і перевірка в самих командах.
- Документи: `ARCHITECTURE.md` §4, `PLAN.md` рішення 17.

## API для картки UI

### Плагін `lifeos-usage`

Під'єднання: залежність `tauri-plugin-lifeos-usage = { path = "../../../plugins/lifeos-usage" }`, `.plugin(tauri_plugin_lifeos_usage::init())`, `"lifeos-usage:default"` у capabilities.

| `invoke("plugin:lifeos-usage\|…", args)` | Відповідь | ПК |
| --- | --- | --- |
| `status` | `{ supported, granted }` | `false, false` |
| `open_settings` | `{ opened }` | `false` |
| `sessions` `{ fromMs, toMs }` | `{ fromMs, toMs, sessions: [{ pkg, label, startMs, endMs }] }` | порожньо |
| `icons` `{ pkgs }` (до 100) | `{ icons: { [pkg]: "data:image/png;base64,…" } }` | порожньо |

- Час — мс UTC. `fromMs`/`toMs` у відповіді — діапазон, який система справді пам'ятає; рівні — даних немає.
- Без дозволу `sessions` відхиляється з `code: "not_granted"`. Події про надання дозволу немає: після повернення в застосунок знову викликати `status`.

### Команди (`caller: "user"`)

- `ws.usage.import { sessions, fromMs, toMs }` → `{ saved, skipped, pruned }`. Передавати відповідь плагіна як є, разом із `fromMs`/`toMs` (з них рахується `usage`).
- `ws.usage.day { date? }` → `UsageDay`: `state`, `minutes`, `byCategory`, `switches`, `apps[]`, `sessions[]`.
- `ws.usage.category.set { pkg, category: "work" | "neutral" | "distracting" | null }` → `{ pkg, category, custom }`; `null` — типова.
- `ws.usage.settings.get {}` і `ws.usage.settings.set { showToAgent?, retentionDays? }` → `{ showToAgent, retentionDays, categories, importedToMs }`.
- `ws.day.report { date? }` → `DayReport` для користувача, `AgentDayReport` для агента.

`DayReport`:

- `usage`: `none | partial | full`; при `none` числа застосунків у `totals` — `null`.
- `totals`: `focusMinutes`, `appMinutes`, `distractingMinutes`, `distractingInBlocksMinutes`, `switches`, `topApps` (5), `planned`, `plannedDone`, `done`, `awakeMinutes`, `untrackedMinutes`.
- `hours[]`: `hour`, `startAt`, `endAt`, `focusMinutes`, `appMinutes`, `distractingMinutes`, `focus[]`, `apps[]`, `done[]`, `planned[]`. Ключ рядка — `startAt`: восени `03:00` буває двічі.
- `timeline[]`: `kind: "plan" | "timer" | "app" | "done"`, `startAt`, `endAt` (для `done` вони рівні), далі поля виду; `status` плану — `done | missed | upcoming`.

### Порядок імпорту

При старті, поверненні в застосунок і перед відкриттям звіту: `status` → якщо `granted`, `sessions { fromMs: importedToMs ?? now − 7 днів, toMs: now }` → `ws.usage.import`.

### На що зважити

- `ws.usage.import` — мутуюча `ws.*`, а після кожної такої команди `mirrorSync` експортує всі файли (`PLAN.md`, рішення 16). Виключити `ws.usage.*`.
- `DayReport` не передавати моделі (підсумок дня, «Огляд»): для неї — виклик із `caller: "agent"`.
- Для `ws.day.report` немає власного підпису в `modules/agent/src/labels.ts` (поза scope).

## Перевірено

- `task.mjs verify` — результат у `receipt.json`.
- `cargo test` плагіна на ПК: 2 тести.
- Kotlin: `SessionBuilder.kt` і `UsagePlugin.kt` скомпільовано kotlinc 2.1.0 з класами Android 16 (API 36) і джерелами Tauri 2.13.1 (клас `Plugin` — заглушка); 12 JUnit-тестів `SessionBuilder` пройшли. Це разова перевірка, у `check` картки її немає.
- `apps/workspace` проходить typecheck зі змінами модуля.

## Не перевірено

- Збірка Gradle, злиття маніфесту, compileSdk 37, Kotlin 2.2.10. CI плагін теж не збирає, доки його не під'єднано до застосунку.
- `src/mobile.rs`: не компілювався (потрібна ціль Android).
- Робота на телефоні: дозвіл, екран налаштувань, справжні події, іконки.

## Відхилення від картки

- Додано `ws.usage.settings.get|set`: інакше налаштування для агента нічим увімкнути.
- Kotlin усе ж скомпільовано поза SDK (див. вище).

## Обмеження

- `ws_day_plan` перераховується протягом дня, тож початковий час уже виконаної задачі без `plan_time` може зникнути зі шкали; у `planned` / `plannedDone` вона лишається, якщо має `plan_date` або термін цього дня.
- Пауза таймера відома лише сумою, тому для `untrackedMinutes` увесь проміжок запису вважається відстеженим.

## Питання до оркестратора

- У маніфесті Workspace немає `allowBackup`, тобто діє типове `true`: Android може класти базу разом із `ws_app_session` у резервну копію Google. Вимкнути копію для всього застосунку чи лише для бази? Вимкнення зачепить і задачі.
