PASS

Checked: task.mjs verify (PASS, check exit 0, 5 files, 0 out of scope); search.ts against local_search.dart line by line (tokenize, haystack, findItems, passagesFor, clip, STOP_WORDS identical); fixtures 21/21 run in search.test.ts; commands are mutates:false, JSON-serialisable output, registered in inboxCommands (visible in `life help inbox`); no secrets, no I/O, no vault writes, no long operations.

Problems (1, non-blocking):
1. modules/inbox/src/commands.test.ts:75-90 — test title says "newest first" but does not assert order (both items added back to back, only length checked). Reproduce: remove the sort in commands.ts:242 and the test still passes.
