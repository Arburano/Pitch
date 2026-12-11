PASS

Check passes (biome, tsc, vitest 28/28), run independently. No secrets or logging in the code. LLM errors (Quota etc.) propagate unchanged; search-provider ProviderError is skipped per spec. Digest is out of scope. Out of scope: other files in modules/inbox/src (commands, index, search) are noted as changed, which verify flags. The orchestrator said only apps/archive is its own, so confirm commands/index/search are the orchestrator's.

Problems:
1. fact-check.ts:~188 gatherEvidence(searches, queries) is called with defaults (perQuery 3, max 18). Dart fact_check.dart uses perQuery: 2, max: 15. Behaviour and the judge prompt differ on real data. Fix: pass { perQuery: 2, max: 15 }. Untested, because the fixtures use one source.
2. research.ts ANSWER_SYSTEM dropped Dart _writeSystem rules: "Answer in the language of the question", "up to 6 findings NEW compared to the archive", "known: 1-3 sentences". Without them the answer language and finding quality change (a Ukrainian question may get an English answer). The spec allows rewriting only the Wikipedia/HN/Reddit mention. Same for PLAN_SYSTEM (the language of the query: local topic -> the question's language, otherwise en; short keyword queries) and CLAIMS_SYSTEM/JUDGE_SYSTEM (skip opinions/advice; keep claim and explanation in the text's language; "supported/contradicted/mixed/unverified" definitions; use unverified unless confident).
3. research.ts ANSWER_SCHEMA: findings.required is ["text","sources","archive"]; Dart requires ["text","sources"]. This changes what the model is forced to emit.
4. User prompts differ from Dart: facts `Search results:` -> `Web sources:` (research.ts), `Sources:` -> `Web sources:` (fact-check.ts), `Text:\n"""\n...\n"""` -> `Text:\n...` (fact-check.ts). The spec only pins `[A1]`/`[1] About`, so this is minor, but you asked for parity. Fix by restoring the Dart strings.
5. fact-check.ts: claim with empty `query` falls back to the claim text; Dart drops it from the queries (queriesIn requires non-empty query). Divergence; the TS behaviour is arguably better, so decide and document it.
6. research.ts: early return when there are no sources skips the "writing" stage callback. Dart emits writing before the check. Stage list differs on the empty path.
7. Tests: spec case 12 (the same query twice -> the source appears once in FactChecker) has no test. No test that a ProviderError (QuotaExceeded) from llm.generateJson propagates out of Researcher.run / FactChecker.check, nor that QuotaExceeded in a search is skipped (research.test.ts).

Re-check: all 7 points fixed (limits 2/15, Dart prompts/schema restored, tests added). Check passes, 34 tests.
