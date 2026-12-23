# Нотатки: workspace-agent-ask

## Рішення

- **Відповідь дублюється повідомленням `agent_message` з `answer_of` + `answer_json` (міграція 0011), id `uuidv5("answer:<question>")`.** Причина: `agent_question` — LWW, і запис «superseded»/«expired» з іншого пристрою (пізніший rev) перезаписав би «answered». Окремий рядок-повідомлення переживає це, а ефективний статус рахується як найвищий (answered > expired > superseded > open). Окремий журнал (як `agent_proposal_decision`) не потрібен.
- **`expired` — похідний** від `expires_at` (без запису при читанні); `agent.question.expire` фіксує статус і відхиляє дії. Причина: команди читання не пишуть у БД; хост викликає expire при відкритті/за таймером.
- **Пропозиції варіантів створюються разом із питанням** (через `Registry.invoke` з `caller: "agent"` — та сама валідація й політика) і приховані з `agent.proposal.list` за замовчуванням (`includeQuestions: true` — показати), не потрапляють у `reply.proposalIds`. Причина: інакше одну з взаємовиключних дій можна було б застосувати окремою карткою поруч із питанням.
- **Рядок активності `agent.ask` — `status: "done"` + нове необов'язкове поле `questionId`**, а не новий статус. Причина: `apps/workspace` має вичерпний `Record<status, …>` (TRACE_ICON); новий статус зламав би typecheck паралельної картки.
- **`agent.answer` не кидає помилку ходу LLM**: повертає `error`, бо відповідь і дії вже збережені (шторка офлайн); продовження — `agent.send { retry: true }`.
- **Нова публічна команда `agent.question.create`** (крім `agent.question.list` і `agent.answer` з документа) — для питань планувальника без LLM; і `agent.question.expire`. Обидві — `agent.*`, агенту не видні.
- **`defaultId` нічого не робить сам** (як у рішенні 20): після терміну питання просто закривається, дій не застосовано.

## Перевірити власнику

- Що справжня Gemini (Flash / Flash-Lite) коректно викликає `agent__ask` зі вкладеними `options[].action.input` (довільний об'єкт → у схемі Gemini `OBJECT` без властивостей) — перевірено лише на ScriptedChatLlm; якщо модель шле порожній `input`, дія `ws.day.move` впаде на валідації й модель отримає помилку.
- Відповідь зі шторки Android (`via: "notification"`) — після картки W8f.
