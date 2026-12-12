# Blocker: apps/archive/src/platform/tauriFs.ts is not in scope.write

VaultFs now requires readBytes, so `pnpm --filter @study/archive typecheck` fails only on tauriFs.ts (TS2741).
Needed one-line fix inside the `tauriFs` object: `readBytes: (path) => fs.readFile(path),`
(platform/index.ts and mock.ts need no change: mock uses MemoryFs, which has readBytes.)

Also: packages/providers/src/feeds.ts and feeds.test.ts show as "out of scope" in verify; I did not touch them (pre-existing change).
