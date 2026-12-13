FAIL

Check re-run (`node scripts/task.mjs verify port-ui-calendar`): PASS, 8 files, 0 out of scope. The logic review from the first round stands.

Playwright, 1440x900, vite on :4335, dev mock data:
- Fixed and confirmed: ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Home and End only ever land on days with records (4, 12 and 13 December). Arrows stop at the ends without losing focus. Enter on a day picks it, closes the sheet and shows the "Показано" chip. Shift+Tab then Tab re-enters the grid on the roving tab stop.

Problem:
1. apps/archive/src/features/inbox/ItemCalendar.tsx (Month, around the `focus` state/effect) - opening the calendar leaves focus on the header "Календар" button outside the dialog, even after waiting 2.5 s. The dialog is open (role=dialog count 1), but Tab goes to "Налаштування" and then the feed links behind the sheet. A keyboard user can't Tab into the grid.
   Repro: open the Inbox, Tab to "Календар", press Enter, press Tab. activeElement is outside `[role=dialog]`.
   Fix: on open, focus the roving tab stop (the day with `tabindex=0`) from an effect, or pass an onOpenAutoFocus handler. If vaul's focus trap isn't working in Sheet, fix it there.
   Noted: the cause may be in packages/ui Sheet (vaul), out of this task's scope. The calendar still has to handle it.

Non-blocking, carried over: no column layout on expanded (disclosed; the owner decides). Count strings have no plural forms ("1 записів").

## Повторна перевірка (оркестратор)

Фокус при відкритті тепер на дні з tabIndex=0 усередині шторки, Tab лишається в діалозі, Esc повертає фокус на кнопку «Календар» (Playwright, 390x844, звіт виконавця). verify — PASS. Вердикт: PASS. Наступна задача: перевірити, чи `Sheet` у packages/ui має повну пастку фокусу.
