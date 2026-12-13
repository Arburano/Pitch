# Дошка задач

Генерується командою `node scripts/task.mjs board`; не редагуй вручну.

| id | назва | статус | агент | оновлено | файли |
| --- | --- | --- | --- | --- | --- |
| agent-infra | Task board, statuses and reports for an external executor agent | done | worker | 2026-12-12 | [card](agent-infra/card.json) [receipt](agent-infra/receipt.json) |
| backup-native | Archive Tauri: streaming zip commands and backup folder scope | done | port-native | 2026-12-12 | [card](backup-native/card.json) [review](backup-native/review.md) [receipt](backup-native/receipt.json) |
| backup-policy | Backup policy in packages/vault: plan, per-topic limits, rotation, due check, streaming IO | done | worker-hard | 2026-12-12 | [card](backup-policy/card.json) [review](backup-policy/review.md) [receipt](backup-policy/receipt.json) |
| ci-archive-android | CI: build the Archive Android APK (compiles the share-target Kotlin) | done | worker |  | [card](ci-archive-android/card.json) |
| finance-db-node | F0: @study/db loads in Node/tsx (embedded migrations, node executor export) | done | worker-hard | 2026-12-13 | [card](finance-db-node/card.json) [report](finance-db-node/report.md) [review](finance-db-node/review.md) [receipt](finance-db-node/receipt.json) |
| finance-design | Finance: first design — static HTML mockups of all main screens (phone + desktop) and a screens doc | done | worker | 2026-12-12 | [card](finance-design/card.json) [receipt](finance-design/receipt.json) |
| finance-dither | Finance: Operations page v2 — separate Expenses / Income, blue accent, Dither Kit look | done | worker | 2026-12-12 | [card](finance-dither/card.json) [receipt](finance-dither/receipt.json) |
| finance-gradient | Finance: drop the dither look — smooth white→blue gradients on Operations v2 | done | worker | 2026-12-12 | [card](finance-gradient/card.json) [receipt](finance-gradient/receipt.json) |
| finance-module-core | F2: modules/finance — money, transactions, accounts, categories, settings, setup, month summary | done | worker-hard | 2026-12-13 | [card](finance-module-core/card.json) [report](finance-module-core/report.md) [review](finance-module-core/review.md) [receipt](finance-module-core/receipt.json) |
| finance-schema | F1: Finance tables, migration 0004, SYNCED_TABLES, ARCHITECTURE §4 | done | worker | 2026-12-13 | [card](finance-schema/card.json) [report](finance-schema/report.md) [review](finance-schema/review.md) [receipt](finance-schema/receipt.json) |
| finance-theme | Finance: cyan-teal accent and hero gradient (owner's reference) in tokens and mockups | done | worker | 2026-12-13 | [card](finance-theme/card.json) [receipt](finance-theme/receipt.json) |
| fix-case-feed | Archive: rename shared/Feed.tsx so Windows resolves the right module | done | zcode-orchestrator | 2026-12-12 | [card](fix-case-feed/card.json) [report](fix-case-feed/report.md) [receipt](fix-case-feed/receipt.json) |
| map-calendar-moodboard | Map Flutter calendar sheet, activity chart and topic moodboard into port specs + fixtures | done | port-mapper | 2026-12-13 | [card](map-calendar-moodboard/card.json) [receipt](map-calendar-moodboard/receipt.json) |
| port-classify | Classify step: auto-sort items into topics | done | port-implementer | 2026-12-12 | [card](port-classify/card.json) [review](port-classify/review.md) [receipt](port-classify/receipt.json) |
| port-digest | News digest over feed entries | done | port-implementer | 2026-12-12 | [card](port-digest/card.json) [review](port-digest/review.md) [receipt](port-digest/receipt.json) |
| port-feeds | Feeds reader (RSS, Atom, YouTube, Telegram preview, Reddit, HN) | done | port-implementer | 2026-12-12 | [card](port-feeds/card.json) [review](port-feeds/review.md) [receipt](port-feeds/receipt.json) |
| port-research | Port research, fact-check and evidence | done | port-implementer | 2026-12-11 | [card](port-research/card.json) [review](port-research/review.md) [receipt](port-research/receipt.json) |
| port-search | Port local search to modules/inbox/search | done | port-implementer | 2026-12-11 | [card](port-search/card.json) [review](port-search/review.md) [receipt](port-search/receipt.json) |
| port-share-target | Share target plugin: Android ACTION_SEND into the Archive app | done | port-native | 2026-12-13 | [card](port-share-target/card.json) [report](port-share-target/report.md) [review](port-share-target/review.md) [receipt](port-share-target/receipt.json) |
| port-transcribe | Transcribe step (subtitles → VTT, local audio/video → Groq Whisper) | done | port-implementer | 2026-12-12 | [card](port-transcribe/card.json) [review](port-transcribe/review.md) [receipt](port-transcribe/receipt.json) |
| port-translate | Translate posts into a translation.json layer | done | port-implementer | 2026-12-12 | [card](port-translate/card.json) [review](port-translate/review.md) [receipt](port-translate/receipt.json) |
| port-trash-backup | Archive: trash screen, zip backups, .stignore | done | port-implementer | 2026-12-12 | [card](port-trash-backup/card.json) [review](port-trash-backup/review.md) [receipt](port-trash-backup/receipt.json) |
| port-ui-calendar | Archive: Inbox calendar sheet and topic activity chart (port) | done | port-implementer | 2026-12-13 | [card](port-ui-calendar/card.json) [report](port-ui-calendar/report.md) [review](port-ui-calendar/review.md) [receipt](port-ui-calendar/receipt.json) |
| port-ui-capture | Archive: capture form for the FAB sheet and the Share sheet | done | port-implementer | 2026-12-13 | [card](port-ui-capture/card.json) [report](port-ui-capture/report.md) [review](port-ui-capture/review.md) [receipt](port-ui-capture/receipt.json) |
| port-ui-item | Archive item screen | done | port-implementer | 2026-12-12 | [card](port-ui-item/card.json) [review](port-ui-item/review.md) [receipt](port-ui-item/receipt.json) |
| port-ui-moodboard | Archive: topic moodboard (feed + canvas) over boards/<topicId>.json (port) | done | port-implementer | 2026-12-13 | [card](port-ui-moodboard/card.json) [report](port-ui-moodboard/report.md) [review](port-ui-moodboard/review.md) [receipt](port-ui-moodboard/receipt.json) |
| ui-backup-settings | Archive: backup settings (size, auto backup, interval, keep, per-topic limits) wired to the streaming backup | done | worker-hard | 2026-12-12 | [card](ui-backup-settings/card.json) [review](ui-backup-settings/review.md) [receipt](ui-backup-settings/receipt.json) |
| ui-list-style | Archive: Flutter-style settings list, reused across screens | done | worker | 2026-12-11 | [card](ui-list-style/card.json) [review](ui-list-style/review.md) [receipt](ui-list-style/receipt.json) |
| ui-news | Archive: News tab (sources, feed, digest, reader, save to archive) | done | port-implementer | 2026-12-12 | [card](ui-news/card.json) [review](ui-news/review.md) [receipt](ui-news/receipt.json) |
| ui-research | Archive: Ask, Research and Fact check in the app | done | port-implementer | 2026-12-12 | [card](ui-research/card.json) [review](ui-research/review.md) [receipt](ui-research/receipt.json) |
| ui-translate-topics | Archive: translation settings and toggle, topic suggestions review | done | port-implementer | 2026-12-12 | [card](ui-translate-topics/card.json) [review](ui-translate-topics/review.md) [receipt](ui-translate-topics/receipt.json) |
| wire-pipeline | Wire transcribe, classify and translate into processing (app + CLI) | done | worker | 2026-12-12 | [card](wire-pipeline/card.json) [review](wire-pipeline/review.md) [receipt](wire-pipeline/receipt.json) |
| wire-research | Expose research and fact-check as commands | done | worker | 2026-12-11 | [card](wire-research/card.json) [receipt](wire-research/receipt.json) |
