# Workspace — перший дизайн (статичні макети)

Відкрий `index.html` у браузері (з диска, без збірки): 13 екранів телефона 390×844 і 3 десктопні 1440×900. Макет статичний, без інтерактиву й бібліотек; графіки — інлайн SVG.

- `workspace.css` — єдине місце для сирих hex: значення родини Archive/Finance (чорне OLED-полотно, сходи сірого, Onest) і пропонований `--g-hero-ws`.
- Токени: `../../packages/ui/src/styles/tokens.css`. Акцент `--c-accent-green`; у `tokens.css` для `data-app="workspace"` поки pink — макет перевизначає його на green (див. пропозиції нижче).
- `shots/` — PNG кожного екрана (`phone-NN.png`, `desk-DN.png`).
- Опис екранів: `docs/workspace/SCREENS.md`. Генерується вручну, без залежностей.

## Пропозиції для tokens.css

- `[data-app="workspace"] { --c-accent: var(--c-accent-green); }` (pink звільняється), блок `[data-app="agent"]` прибрати.
- `--g-hero-ws`: м'який hero (акцент 44% → 20% → `--c-surface`), коротший за `--g-hero` Finance, щоб білий текст на картці-брифінгу лишався читабельним.
