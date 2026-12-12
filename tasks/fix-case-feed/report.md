# Звіт: fix-case-feed

## Що зроблено

- `apps/archive/src/shared/Feed.tsx` перейменовано на `FeedView.tsx` через `git mv` (історія зберігається); вміст файла не змінювався, жодного рядка.
- Чотири імпортери тепер беруть компоненти з `../../shared/FeedView`: `features/inbox/InboxScreen.tsx`, `features/item/ItemScreen.tsx`, `features/search/SearchScreen.tsx`, `features/topics/TopicsScreen.tsx`.
- `apps/archive/src/shared/feed.ts` (групування за днями, підписи) не чіпали — саме до нього на Windows випадково резолвився специфікатор `shared/Feed`.
- `pnpm exec biome check --write` на п'яти файлах картки: виправлень не знадобилось.

## Відхилення від картки

немає

## Що не зроблено / ризики

- Це лише усуває єдину реальну колізію імен у репозиторії (`Feed.tsx` проти `feed.ts`). Пара `list.tsx` / `lists.ts` безпечна — різні основи імен.
- Інші збої на Windows, які видно в базовому прогоні `pnpm test`, ця картка не чіпає (вони поза її scope): `apps/cli/src/cli.test.ts` шукає `node_modules/.bin/tsx` без `.cmd`, тому падає лише на Windows; `modules/inbox/src/commands.test.ts` («backs up to a zip…») склеює абсолютний шлях Windows як відносний (`mkdir 'C:\…\Temp\C:\…\Temp'`).
- `tasks/*/{card,receipt}.json` інших задач досі згадують `shared/Feed.tsx` — це історичні записи, їх не оновлювали.

## Як перевірити вручну

- На Windows: `pnpm --filter @study/archive typecheck` — раніше 16 помилок TS2305/TS1149/TS1261 у `shared/Feed`, тепер має бути чисто.
- `pnpm --filter @study/archive build` тепер доходить до `vite build` і створює `apps/archive/dist` (без нього не компілюється Rust-крейт Archive).
- На Linux/macOS з чутливою до регістру ФС поведінка не змінюється: той самий файл, лише інше ім'я.

## Питання до оркестратора

немає
