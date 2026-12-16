# sport-bodymap — звіт

**Зроблено.** Нова карта мʼязів спереду/ззаду, намальована з нуля: висока атлетична фігура з тонким світлим контуром (голова, шия, кисті, стопи), кожен мʼяз — окрема округла форма з вузькими темними зазорами, неактивні — сірі, активні — помаранчеві кроки тепла, «відновлюється» — штрихування.

**Файли**
- `design/sport/body/bodymap.mjs` — дані й рендер (без залежностей), API: `paths`, `renderBody`, `silhouette`, `standaloneSvg`, `CROPS`, `MUSCLES`.
- `design/sport/body/front.svg` (42 path з `data-muscle`), `back.svg` (33) — генерує `build.mjs`.
- `design/sport/build.mjs` — `muscleMap()` тепер обгортка `renderBody`; `miniCrop` для малих карт; `HEAT_NOW.lowback` → `lowerback`; запис SVG-ресурсів.
- `design/sport/sport.css` — `--sp-body-fill/line`, `--sp-muscle-0`, тепло на карті поверх сірого мʼяза, `.bodymap.mini`.
- `design/sport/index.html`, `shots/phone-18.png`, `phone-21.png`, `phone-22.png`, `desk-D3.png` — перегенеровано.
- `docs/sport/SCREENS.md` (розділ «Карта мʼязів», п. 18), `docs/sport/PLAN.md` (ідентифікатори груп), `design/sport/README.md` (розділ `body/`: ідентифікатори, правила кольору, ліцензія — власна робота).

**Групи `data-muscle`:** chest, delts, biceps, triceps, forearms, abs, obliques, traps, lats, lowerback, glutes, quads, adductors, hamstrings, calves.

**Перевірка:** `node design/sport/build.mjs` + перевірка картки (≥ 14 мʼязів у кожному SVG) — ok; знімки переглянуто з 2× збільшенням (карта 18, D3, 22, малі карти 21).

**Рішення й що перевірити власнику:** `tasks/sport-bodymap/notes.md`.
