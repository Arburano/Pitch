PASS

Check (own run, exit 0, biome/typecheck/vitest). `task.mjs verify` shows FAIL only because of out-of-scope files from another task (ignored per the request).

Problems
1. packages/vault/src/backup.ts:55-60 (createBackup/walk) and :93 (openBackup/unzipSync); apps/archive/src/platform/index.ts:116-130 (saveBackup/pickBackup). The whole archive is read into memory (readBytes per file, then a synchronous zipSync). Restore reads the whole zip and runs a synchronous unzipSync. There is no size guard and no typed "too big" error. With a multi-GB Inbox (videos) the WebView runs out of memory or freezes, and Settings shows a raw OOM error or nothing. To reproduce, put a few large files into Inbox/items/.../files/ and press Create backup. The spec also asks for streaming/Rust for large archives. Fix: sum file sizes (fs.stat) before zipping and throw a localized BackupTooLargeError above a limit (for example 512 MB). Do the same for the zip size before restore. Better: a Rust streaming command.
2. packages/vault/src/backup.ts:~132-136 (restoreBackup). Foreign zip entries ending in .partial or under .cache/ are restored, because only .tmp is filtered. The backup itself never writes them, so this is minor. Add skipInBackup for entry names for symmetry.

Checked and OK
- zip-slip: safeEntry rejects "..", absolute paths, "\" and drive letters; test at backup.test.ts:109. Restore only adds files (writeNew checks exists upstream) and never overwrites.
- STIGNORE_TEXT is exactly the fixture text with a trailing \n, and a test exists.
- purge: emptyTrash is limited to trash/, uses a strict < and the 30-day boundary is tested (vault.test.ts:232). It runs at app open and errors are logged (data.tsx:112).
- Backup skips .tmp, .partial and .cache. Secrets live in platform/secrets, not in Inbox, so they are not in the zip.
- Capability: adds only dialog:allow-save, with the reason in the description. tauri-plugin-dialog 2.9.0 commands.rs:194-198 does add the chosen file to the fs scope, so no Rust command is needed.
- Commands inbox.backup/restore/trash.* are present (defineCommand) in modules/inbox/src/commands.ts. I did not run `life help inbox`.

Re-check: size guard (stat-sum before reads, zip size before unzip) and restore skip of .tmp/.partial/.cache confirmed; check exit 0. Both problems fixed.
