# auto-topics — авто-сортування записів за темами (F4)

Призначення: після `enrich` визначити тему запису через `Classifier`; висока впевненість — тема ставиться сама (`by: ai`), низька — запис лишається без теми з пропозицією в Review (AI пропонує, користувач вирішує).

Джерела: `docs/classification.md`, ADR-0004, `docs/data-model.md`, `schemas/item.schema.json`, `schemas/project.schema.json`. Dart-коду класифікатора немає: `status.classify` є лише у списку кроків (`app/lib/vault/vault.dart:120`), `CaptureInput.projectId` (`vault.dart:63`: null = «Auto», тобто класифікатор), `setProjects` (`vault.dart:448`, `by: user`). Dart-тестів на пороги немає. Специфікація — документи; фікстури порогів виведені з документів, не з Dart.

## Вхід (ClassifyRequest)

- Запис: `ai.title`, `ai.summary`, `ai.tags` (у `classification.md` не згадано, додано як опційне, див. відкриті питання), `userNote`, перші ~2000 токенів тексту (content / transcript / ocr).
- Зображення: мініатюра або 1–3 кадри, лише для візуального контенту.
- Джерело: `source.platform`, `source.author`.
- `options`: неархівні проекти з `localOnly: false`. Опис варіанта = `description` + « сюди: » + `include` + « не сюди: » + `exclude`. Плюс варіант `__new__` («Нічого не підходить / нова тема»). Ліміт 255.
- Пропуск класифікації: `projectId` задано вручну або в `projects[]` є запис `by: user` → `status.classify = skipped`, API не викликається.
- `localOnly` проекти в `options` не потрапляють (ні id, ні опис, ні назва) — жодного витоку імен приватних тем.
- Порожній `options` (0 проектів або лише `localOnly`) → API не викликається (див. «Порожній стан»).

## Інтерфейс Classifier

```ts
export interface ClassifyOption {
  id: string;
  description: string;
} // "__new__" зарезервовано
export interface ClassifyRequest {
  itemId: string;
  title?: string;
  summary?: string;
  tags?: string[];
  userNote?: string;
  text?: string;
  images?: Uint8Array[];
  source: { platform: string; author?: string };
  options: ClassifyOption[];
}
export interface ClassifyResult {
  choice: Record<string, number>; // p для кожного option.id (включно "__new__"), 0..1; сума не обов'язково 1
  also?: Record<string, number>; // незалежне «чи стосується також» для id, без "__new__"; відсутнє = крок also пропущено
  contentType?: ContentType;
  value?: number; // value 0..3; шар ai, не класифікація (уточнити власника)
  model: string;
}
export interface Classifier {
  classify(req: ClassifyRequest): Promise<ClassifyResult>;
}
```

Помилки (sealed `ClassifierError`):

- `quota` → `waiting_quota`, задача чекає (не падає).
- `unavailable` (API beta вимкнено / 404 моделі) → fallback на іншу реалізацію, якщо налаштована; інакше `failed`.
- `bad_response` (не JSON, `p` поза [0,1], немає ключа для якогось `option.id`) → `failed`, повтор.
- `transport` → `failed`, повтор за схемою queue (1 / 5 / 30 хв).

Реалізація-заміна (Gemini Flash, structured output): JSON-схема `{ choice: {[id]: number}, also: {[id]: number}, contentType?, value? }`; промпт містить список options з описами. Не нормалізувати `choice` до суми 1, щоб пороги означали те саме. Ризик: Flash не калібрований → пороги треба перевірити на реальних записах; до перевірки бажано більше `needs_review`.

## Рішення (алгоритм)

Константи (налаштування): `autoP1 = 0.75`, `autoGap = 0.20`, `knnBypass = 0.90`, `alsoMin = 0.70`, `knnK = 10`, `candidatesN = 5`. Порівняння `≥`/`<` з eps 1e-9.

1. `options` порожній → `needs_review`, `proposeNew = true`, `projects[]` не змінюється.
2. Сортуємо `choice` за p спадно: `w` = переможець, `p1` його p, `p2` другий (включно з `__new__` — інтерпретація, див. відкриті питання).
3. `candidates` = топ-5 `{id, p}` (включно `__new__`) → `item.candidates`.
4. `w == "__new__"` → `needs_review`, `proposeNew = true`.
5. `p1 < 0.75` або `p1 − p2 < 0.20` → `needs_review`.
6. Другий сигнал: `neighborTop2` = два найчастіші проекти серед 10 найближчих уже розсортованих записів за ембедінгом. Якщо `w ∉ neighborTop2` і `p1 < 0.90` → `needs_review`. Сусідів немає → гейт пропущено (припущення).
7. Інакше auto: `projects += {id: w, primary: true, by: "ai", confidence: p1}`; для кожного `id ≠ w` з `also[id] ≥ 0.70` (не `localOnly`) → `{id, primary: false, by: "ai", confidence: also[id]}`; `status.classify = done`.

## Записи (writes)

- `item.json`: `projects[]` (замінюються лише записи `by: ai`; `by: user` ніколи не перезаписуються), `candidates[]` (топ-5, завжди при classify), `fields.projects` = now ISO, `status.classify`, `ai.contentType` / `ai.value`, якщо є.
- Статуси: `done` | `needs_review` | `skipped` | `failed` | `waiting_quota`.
- `needs_review`: `projects[]` без `ai`-записів (запис без теми), `candidates` заповнено, сповіщення з топ-2 і «Інше…».
- Запис лише через `packages/vault` (tmp → rename). SQLite `item_projects` — індекс, перебудовується з файлів.

## Навчання на правках

- Правка теми → `projects[].by = user`. Перед перезаписом прочитати попередній `by: ai` і додати рядок `corrections {item, from, to, at}`. Dart `setProjects` цього не робить — прогалина, у TS закрити.
- Після правки Flash пропонує коротке правило (`include` / `exclude`); користувач підтверджує або редагує; запис через `updateProject`. Автоматично не дописувати.
- Дайджест проекту (раз на тиждень / 20 записів) — поза F4 (`research`).
- Метрики налаштувань: частка `done` з `by: ai` серед classify; частка правок за 30 днів (з `item.json`); проекти з найбільшою кількістю правок.
- Зміна опису проекту не перераховує вже призначені записи (пропозиція; документи мовчать).

## Порожній стан (zero projects)

- API не викликається. Запис → `needs_review` + `proposeNew`. Flash генерує `name` + `description` для нової теми окремим запитом; користувач підтверджує в Review.
- Запис не втрачається і не створює тему без підтвердження.

## Крайові випадки (покриті фікстурами)

- Поріг p1 = 0.75 включно → auto; 0.74 → needs_review.
- Gap = 0.20 включно → auto; 0.19 → needs_review; tie → needs_review.
- Переможець `__new__` → needs_review з proposeNew.
- kNN-гейт блокує при p1 < 0.90; при p1 = 0.90 і 0.89 — відповідно пропускає / блокує.
- also ≥ 0.70 додає другий проект `primary: false`; 0.69 — ні.
- Без сусідів гейт пропущено.
- Лише localOnly або 0 проектів → без API, needs_review + proposeNew.
- Запис з ручною темою → skipped, без виклику.

## Залежності (ID з MAP.md)

- `llm` (F0/F1, Gemini, rate limiter) — реалізація Classifier.
- `pipeline` (F2) — крок `classify` після `enrich`, статуси, `waiting_quota`.
- `vault` і `queue` (F0) — запис `item.json`, задача.
- `search` / embed (F2) — ембедінги для kNN-гейта; без них гейт вимкнено.
- `messages` / `notify` (F0/F1) — сповіщення `needs_review`.
- `ui-topics` (F3), `ui-shell` (F3) — Review і вибір теми.
- `research` (F2) — дайджест після правок (поза межами F4).

## Не можна перенести 1:1

- `gemini-decision-1` (Decisions API, v1beta, запуск 11.11.2026): формат запиту в репо не зафіксовано; доступність на безкоштовному тарифі не перевірено. Тому тільки за `Classifier`; заміна — Flash.
- Калібрування: Flash-ймовірності не калібровані; пороги 0.75 / 0.20 / 0.90 переносимо як стартові значення.
- Android-сповіщення з кнопками відповіді без відкриття застосунку — нативне (`plugins/background`, notify).
- Генерація назви й опису нової теми — окремий LLM-виклик, не `Classifier`.
- Фонове виконання: на Android WebView призупиняється; класифікація як задача `queue`, доробляється при відкритті.
- Атомарний запис Dart (`*.tmp` → rename) відтворити в `packages/vault`.

## Відкриті питання

1. «Лише локальна класифікація (крок 5)» у `classification.md` — крок не визначено. Прийнято: `localOnly` проекти в API не відправляються і не є варіантами; локального скорингу немає, доки не визначено.
2. Чи входить `__new__` у p2 — прийнято: так (консервативно).
3. Чи пишуться `also`-проекти при `needs_review` — прийнято: ні (лише у `candidates`).
4. Чи відправляти `ai.tags` у запит — не в документах; опційно.
5. Чи `contentType` / `value` пише classify чи enrich — власник шару не визначений.
6. Порожні сусіди kNN — прийнято: гейт пропущено.

## Фікстури

`docs/port/fixtures/auto-topics.json`: поріг-рішення (з `classification.md`, позначені припущення) + Dart-похідні випадки (`vault_test.dart:97,123`, `enrich_test.dart:101,120,244`).
