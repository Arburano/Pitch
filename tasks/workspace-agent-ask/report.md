# Звіт: workspace-agent-ask

## Що зроблено

- `packages/db`: таблиця `agent_question` (`lww`, `SYNCED_TABLES`) і колонки `agent_message.answer_of` / `answer_json`, міграція `0011_soft_star_brand.sql` + `migrations.gen.ts`; тест у `src/agent.test.ts`.
- `modules/agent/src/questions.ts`: схема `agent.ask` (`askSchema`), `toQuestion` з правилом answered > expired > superseded > open (з урахуванням повідомлення-відповіді й терміну), `questionViews`, `endOfLocalDay`, тексти «Обрано: …» і рядки для історії моделі.
- `loop.ts`: вбудований інструмент `agent__ask` (`askTool`, `AskHandler`); виклик зберігає питання, повертає моделі `{ status: "asked", questionId }` і завершує хід; друге питання за відповідь — помилка.
- `commands.ts`: `agent.send` додає інструмент, наперед генерує id відповіді, нове повідомлення закриває відкрите питання (`superseded`, дії відхилено), повертає `question`; `agent.answer`, `agent.question.list`, `agent.question.create` (планувальник без LLM, стабільні id питання й розмови), `agent.question.expire`; `agent.thread.get` повертає `questions`; `agent.proposal.list` ховає пропозиції варіантів (`includeQuestions`); видалення розмови прибирає питання.
- Варіанти з `action` → пропозиції під час питання; вибір застосовує вибрані (з перевіркою політики), решта — `rejected` з приміткою `question`.
- Промпт: правило 6 (пропозиція vs питання, одне питання на відповідь).
- Тести `modules/agent/src/questions.test.ts` (12) на ScriptedChatLlm: завершення ходу, приховані пропозиції, відповідь після «перезапуску» з новим ходом, офлайн + retry, валідація, multi/other, superseded, термін і expire, питання планувальника без мережі, політика, злиття двох пристроїв, `toQuestion`, `endOfLocalDay` (DST).
- Документи: `docs/ARCHITECTURE.md` §4, `docs/workspace/PROACTIVE.md` — розділ «Реалізація W8b (модуль)». Рішення — `tasks/workspace-agent-ask/notes.md`.

## Відхилення від картки

- Дві колонки в `agent_message` (`answer_of`, `answer_json`) — щоб відповідь пережила LWW рядка питання (пояснення в notes.md).
- Додаткові команди `agent.question.create` і `agent.question.expire` (helper планувальника — команда, щоб його викликали хост, UI і CLI).
- Існуючий тест у `agent.test.ts` оновлено: серед інструментів тепер є `agent__ask` (решта `agent__*` — як і раніше, ні).

## Що не зроблено / ризики

- UI (картка в чаті, шторка) — окремі картки. Перевірка зі справжньою Gemini — у «Перевірити власнику» в notes.md.
- `defaultId` після терміну нічого не застосовує (за рішенням 20).

## Як перевірити вручну

`(cd modules/agent && pnpm vitest run src/questions.test.ts)`; у застосунку після UI-картки: попросити агента «що перенести на завтра?» при переповненому плані → картка питання → вибір змінює `plan_date`.

## Питання до оркестратора

немає
