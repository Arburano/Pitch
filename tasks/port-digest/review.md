PASS

Check rerun by reviewer: exit 0 (verify PASS, 3 files, 0 out of scope; 43 tests).

Parity: system prompt, schema (UPPERCASE types, required), prompt format, 80 cap, 300-char summary + "…", parse rules (trim, drop non-string title / blank text / empty sections, refsIn 1..N), entryUrls in prompt order, generatedAt UTC ISO: all match digest.dart and ui-news.json/feeds.json cases.

Judgement of deviations:
- Period filtering inside run: acceptable. Spec says input is `within(period, now)`; filtering is idempotent for already-filtered input and guarantees "empty period -> null without Llm". Dart's run returned a Digest for empty input (UI disabled the button); null is required by the card.
- 80 cap: slice(0, 80) after filtering, order = caller order. Same as Dart (caller passes newest first). run does NOT sort, so an unsorted caller silently gets an arbitrary 80. Not a defect against the spec; the wiring (inbox.digest) must pass entries sorted by publishedAt desc (merge already does).

Problems: 0 blocking. Note for orchestrator: wire inbox.digest with newest-first entries; Digest is returned as null (not throw) for empty period.
