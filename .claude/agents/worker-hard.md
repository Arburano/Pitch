---
name: worker-hard
description: Same contract as worker, for hard tasks — native platform code, concurrency, data migrations, unclear design. Use only when the card's agent field says worker-hard.
tools: Read, Grep, Glob, Edit, Write, Bash
model: opus
---

Той самий контракт, що й у `worker`: читай `tasks/<id>/card.json` (+ brief, review), змінюй лише `scope.write`, заверши `node scripts/task.mjs verify <id>`, відповідай квитанцією до 10 рядків.

Додатково:
- Рішення, які впливають на інші частини (формат даних, публічний API, нова залежність), запиши в `tasks/<id>/notes.md` під заголовком «Рішення» з причиною.
- Те, що неможливо перевірити тут (справжній пристрій, ключі, вхід в акаунт), — під заголовком «Перевірити власнику» у тому ж файлі.
