# Звіт: port-ui-calendar

## Що зроблено

- `shared/calendar.ts`: чиста логіка (calendarGrid, межі й навігація місяців, activityBars з календарною різницею днів y/m/d, localDay із tz); `now`/`today` інжектяться.
- `shared/calendar.test.ts` проганяє всі кейси `docs/port/fixtures/ui-calendar.json` (включно з DST у Europe/Kyiv): 15 тестів зелені.
- `activity()` у `lists.ts` тепер на `activityBars` (календарна арифметика).
- `features/inbox/ItemCalendar.tsx`: `Sheet` (bottom на compact, side на інших), місячна сітка, стрілки, дні без записів неактивні, цілі 44px, стрілки клавіатури рухають день, Enter обирає.
- `InboxScreen`: іконка календаря в заголовку (неактивна без записів), вибір дня фільтрує стрічку, чип скидання дня.
- `TopicsScreen`: графік на `activityBars` (нуль = 4% від maxY, сьогодні білий, reduced motion).
- Рядки uk+en у `i18n`.
- Скріншоти: /tmp/claude-0/s/194254705858/scratchpad/calendar/ (3 в'юпорти, календар і теми).

- Після рев'ю: roving tabindex (один день tabIndex=0: фокус/вибраний/сьогодні/перший активний), `aria-disabled` замість `disabled`, стрілки пропускають дні без записів і переходять між місяцями, Home/End; тести `nextEnabledDay`/`edgeEnabledDay`.

- Фокус: при відкритті шторки фокус переходить на день з tabIndex=0, при закритті повертається на кнопку календаря (Playwright: Tab лишається всередині діалогу, Esc повертає на «Календар»).

## Відхилення від картки

Замість прокрутки до дня стрічка фільтрується за днем (як у специфікації); `FeedView.tsx` поза scope.

## Що не зроблено / ризики

Стан `error` для графіка окремо не додано (екран тем уже показує скелетон до `ready`). Режим «колонка» на expanded не робився: Sheet лишається side sheet.

## Як перевірити вручну

`cd apps/archive && pnpm exec vite --port 4333`, відкрити «Вхідні», натиснути іконку календаря, обрати день.

## Питання до оркестратора

немає
