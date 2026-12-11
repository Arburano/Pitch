FAIL
apps/archive/src/shared/list.tsx:114 — Switch is h-8 (32px), and the row is not clickable, so the only target for "Process automatically" is smaller than the 44px rule — measure the button at 390 px width, or check that Switch has no min-h-11 / hit area
apps/archive/src/shared/list.tsx:55 — arbitrary value `max-w-[50%]` in a component (token-only rule) — grep `\[` in the className strings
apps/archive/src/shared/list.test.tsx:1 — tests only use renderToStaticMarkup: onClick/onChange/disabled and the Switch toggle are never fired, and SettingsScreen behaviour (folder, keys, Telegram, process, language) has no test — mutate Switch onChange to a noop and the tests stay green
apps/archive/vitest.config.ts, docs/port/{specs,fixtures}/* — out of scope, so `task.mjs verify ui-list-style` prints FAIL. The orchestrator confirmed these were changed outside this task. The check command itself exits 0 (biome, typecheck, 11 tests).

Checked and fine: the old SettingsScreen behaviour is preserved (folder picker and default, key sheets, Telegram sheet/pull/guide, process now, language and model sheets). The new keys (usedFor, process.auto, storage) are in both uk.ts and en.ts. Switch has role=switch and aria-checked. Rows are buttons with min-h-11. No secrets, no skip, no .only.
