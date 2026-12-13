# Workspace — план збірки

Дизайн: `design/workspace/` (v2: проєкти із задачами, нотатки-сховище, агент) + повернута вкладка **Огляд** (рішення власника 13 груд 2026). Екрани: `docs/workspace/SCREENS.md`.

Навігація — 5 вкладок: **Сьогодні · Проєкти · Нотатки · Агент · Огляд**.

## Архітектура

- **`apps/workspace`** (`@study/workspace`) — окремий Tauri v2-додаток за зразком `apps/finance`: `data-app="workspace"` (акцент `green`), порт dev **1450**, `src/platform/{index,mock,tauri}.ts`; mock — sql.js з копією в IndexedDB (як Finance) + сховище нотаток у пам'яті/IndexedDB.
- **`modules/workspace`** (`@study/workspace-module`) — команди `defineCommand`: `ws.project.*`, `ws.task.*` (зокрема `ws.task.quick` — розбір фрази «завтра о 20 … #проєкт !1 нагадай за 30 хв»), `ws.today`, `ws.review.*`, згодом `ws.note.*`. Один шлях для UI, CLI `life ws …` і агента (мутації агента — пропозиції).
- **Проєкти й задачі** — синхронізовані таблиці SQLite (`ws_project`, `ws_task`), запис лише через `createRepository`. Нагадування — масив зсувів у хвилинах (`reminders_json`), повтор — RRULE-підмножина (`FREQ=DAILY|WEEKLY|MONTHLY;INTERVAL=n;BYDAY=…`). Час — UTC ISO + `due_local_date` / `due_local_time` для групування.
- **Нотатки** — звичайні `.md` з YAML front matter у теці-сховищі (сумісно з Obsidian: теки = каталоги, `[[вікі-посилання]]`), синхронізація файлів — Syncthing. SQLite — лише локальний пошуковий індекс (FTS5) і граф посилань, перебудовується з файлів. Проєкт посилається на свою теку (`notes_folder`).
- **Агент** — чат у вкладці «Агент» (і панель праворуч на ПК); провайдер через `AiProvider` (`packages/ai`, лише безкоштовні моделі), інструменти — `toolDefinitions` усіх модулів; дії, що змінюють дані, — пропозиції з підтвердженням.
- **Огляд** — день / тиждень / місяць: виконано vs заплановано, фокус по проєктах, плитки інших додатків (через їхні команди), текст агента; «Зберегти як нотатку» кладе огляд у `Огляди/`.

## Задачі (по черзі)

| id                       | що                                                                     | залежить від |
| ------------------------ | ---------------------------------------------------------------------- | ------------ |
| W0 `workspace-design-v3` | дизайн: 5 вкладок, повернути «Огляд»; токени: workspace → green        | —            |
| W1 `workspace-schema`    | `ws_project`, `ws_task` у `packages/db`, міграція, SYNCED_TABLES       | —            |
| W2 `workspace-module`    | `modules/workspace`: проєкти, задачі, quick-add, today, review         | W1           |
| W3 `workspace-app-tasks` | `apps/workspace` у браузері: Сьогодні, Проєкти, Проєкт, Задача, Огляд | W0, W2       |
| W4 `workspace-notes`     | сховище нотаток, пошук, редактор, посилання                            | W3           |
| W5 `workspace-agent`     | чат агента, пропозиції, пошук по нотатках                              | W3, W4       |
| W6 `workspace-android`   | Tauri, SQLite, `gen/android`, APK у CI, сповіщення-нагадування         | W3           |

## Рішення

1. Один додаток Workspace = проєкти й задачі + нотатки + агент + огляд (замість окремих Workspace і Agent). Акцент — `green`; рожевий звільнено.
2. Схема W1 (`packages/db`, міграція 0005, обидві таблиці LWW): `ws_project` — name, goal?, status (active|paused|done), sort_key, notes_folder?, icon?, due_date?; `ws_task` — project_id? (null = Вхідні), parent_id?, title, note_md?, status (todo|doing|done|cancelled), priority 1–4 (4), due_at?, due_local_date?, due_local_time? (null = весь день), time_zone?, reminders_json, repeat_rule?, checklist_json, links_json, sort_key, completed_at?, source (user|agent|quick). Деталі — ARCHITECTURE §4.
