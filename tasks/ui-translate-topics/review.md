PASS

Round 2: 0 проблем. Verify перезапущено: PASS (9 файлів, 0 поза scope, check exit 0).
- Dismiss більше не зациклюється: dismissTopicSuggestions ставить skipped з CLASSIFY_DISMISSED, ClassifyRunner.plan() повертає skip, StepQueue не підхоплює запис знову (перевірено в modules/inbox/src/pipeline/classify.test.ts і apps/archive/src/shared/processing.test.ts).
- Є тести accept/dismiss від початку до кінця (processing.test.ts, "topic suggestions end to end").
- Retry (data.tsx:215: setStep pending без error) очищає причину, тож клас-фікація знову запускається; перевірено тестом у classify.test.ts (calls 1 -> 2).
