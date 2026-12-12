PASS

Check run independently: biome, typecheck and vitest src/pipeline/transcribe pass (15 tests). `task.mjs verify` reports FAIL only because of out-of-scope files from other tasks, which is ignored by agreement.

Verified: error texts match Dart exactly (transcribe.ts:18-22). `skipsPrivate` and `marksRunning` are set, and the core honors skipsPrivate (stepQueue.ts:96). MissingKey from the transcriber becomes skipped(noKey) (transcribe.ts:160), and a missing key in run also gives skipped(noKey) (:144). The size is checked through `fs.size` before `readBytes` (:183-185). Staging goes through VaultFs under `.cache/staging/audio-<id>`, is removed before creation and in `finally` (:149-173). TranscribeFailed becomes a failed step with its message (stepQueue.ts:159-163). QuotaExceeded propagates. No secrets, no node:fs. Commands and the vault format are not touched, so checks 3, 5 and 6 do not apply. The BytesFs API (`readBytes(path): Promise<Uint8Array>`) is fine as a minimal extension. Reading up to 25 MiB into memory is the known spec risk and is accepted for now.

Problems (2, both minor):
1. transcribe.ts:139-142 and test file: the branch "subtitles without speech and no audio source -> skipped(noSpeech)" is an intentional deviation from Dart (which would crash on `item.url!`) and has no test. Reproduce: an item with only a `[Music]` VTT; no test covers it.
2. transcribe.test.ts:266-271: the staging cleanup test covers only the success path. The `finally` cleanup after TranscribeFailed (TOO_LONG, or the oversized-local failure) is not asserted. Add `fs.list("/Inbox/.cache/staging")` equal to `[]` after the failed cases at :194-213.

Not a defect: no runner-level test that `skipsPrivate` is true, because the core checks it.
