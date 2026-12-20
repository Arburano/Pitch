# workspace-model-select — нотатки виконавця

## Рішення

- **Посилання на модель `<provider>:<id>`** (`gemini:gemini-flash-latest`, `groq:openai/gpt-oss-120b`) у `ws_setting`, `agent_thread.model`, `agent_message.model`. Причина: у Groq id містять `/`, а провайдер треба знати без каталогу; голий `gemini-…` читається як Gemini (сумісність).
- **Нова синхронізована таблиця `ws_setting`** (key / value_json, id = UUIDv5 `ws:set:<key>`, міграція 0009) — у PROACTIVE вона вже описана, але в схемі її не було. Причина: налаштування моделі мають синхронізуватися (не секрет). Паралельні W8c–W8f можуть писати туди `ws.mirror.enabled`, `ws.notifier` тим самим способом (див. `wsSettingId` у `modules/agent/src/models.ts`). Конектору GAS нічого додавати не треба (LWW; нові колонки він додає сам).
- **Id команди `agent.thread.set-model`, а не `agent.thread.setModel`**, як у PROACTIVE.md: `defineCommand` приймає лише нижній регістр. PROACTIVE.md не правив (його редагує оркестратор) — там варто замінити назву.
- **`agent.settings.get` / `agent.settings.set`** замість загального `settings.set` з SCREENS §24: у Workspace немає модуля `settings.*`, а налаштування моделі — справа агента.
- **`AgentCtx.models?: AgentModelHost`** (публічний API модуля): хост дає `hasKey`, `available`, `fetchGemini`, `fetchGroq`, `llm(model)`, `usage(model)`. Без нього модуль працює як раніше через `ctx.llm` (CLI, старі тести).
- **`TraceEntry` помилки отримав `model?` і `switchTo?`** — картка «Перемкнути на …» без `agent.ask` (той прийде у W8b).
- **`toAgentError(…, provider)`** — тексти помилок називають провайдера («Додайте ключ Groq…»); типово «Gemini».
- **`GeminiModel` став інтерфейсом `{ id, limit }`** (був union двох констант) — щоб передавати моделі з API.
- **Allowlist Groq у коді** (`GROQ_MODELS`: Llama 3.3 70B, GPT-OSS 120B, Llama 3.1 8B); список з API лише перетинається з ним. Причина: «лише безкоштовні й перевірені на інструменти».
- **Експериментальні моделі Gemini** (не в allowlist, не виключені, напр. `gemma-*`) — ліміт-оцінка 5/хв · 100/день, видно лише з перемикачем.
- **Лічильники «сьогодні N»** — `localStorage` (`workspace.agent.usage.*`), лише пристрій, не секрет; блокування після 429 — у пам'яті.
- **Автооновлення каталогу** при кеші > 7 днів — не частіше раз на 10 хв (інакше кожен refresh UI з невірним ключем ходив би в мережу).
- **`e2e/screens.mjs`: `ONLY=screens,a11y,quick,timer,notes,agent,projects,models`** — щоб знімати лише частину. Рядок про це в AGENTS.md «Команди» (поза scope) варто додати оркестратору.
- Нових залежностей немає.

## Перевірити власнику

- Справжній ключ Gemini: «Оновити» в «Модель агента» дає список з API без Pro/image/TTS; вибрана модель реально відповідає (у `agent_message.model`).
- Groq з власним ключем: виклик інструментів працює, немає «Request too large» (TPM безкоштовного тарифу); ключ переживає перезапуск у Windows Credential Manager / Android Keystore.
- Tauri http-scope `https://api.groq.com/*` на пристрої (у браузері не перевіряється).
- Записано в `БОРГИ.md` §3.
