PASS

Check run independently (node scripts/task.mjs verify ui-news): exit 0, inbox 161 tests, archive 83 tests, 0 out of scope.

Verified: cache is localStorage `archive.news` / `~/.config/lifeos/news.json` (tmp + rename), never in Inbox/; sources only via vault.listSources/addSource/updateSource/deleteSource; saveNewsEntry uses findByUrl(canonical) then createItem; entriesForPeriod sorts newest first before Digester; all HTTP via platform http (mock uses fake http); no dangerouslySetInnerHTML, reader renders blocks as text, img has referrerPolicy no-referrer; news.* keys identical in uk and en; inbox.news.refresh and inbox.digest registered via defineCommand.

Problems (non-blocking, 2):
1. apps/archive/src/features/news/SourcesScreen.tsx:62 shows the raw provider error text (cache.errors[id], English `e.message`) as the subtitle. Not localized. Repro: add an rss source with a bad URL while in uk locale. (The spec literally says "error text", so this is a judgement call.)
2. apps/archive/src/features/news/useNews.ts:~66-85 refresh() has try/finally without catch. If vault.listSources or store.save throws, the promise rejects unhandled (addSource calls `void refresh(s.id)`, and the Refresh button uses `void news.refresh()`). Repro: make localStorage.setItem throw (quota full) and press Refresh.
