FAIL

Check (biome, typecheck, vitest classify): passes, 21 tests. Issues: 1

1. modules/inbox/src/pipeline/classify.ts:264-267 (ClassifyRunner.run): `kept` is taken from the `entry` snapshot read before the Gemini call. If the user sets a topic (by:"user") while the call is in flight, setStep writes `projects: [...kept, ...d.projects]` from the stale snapshot. This overwrites the user's choice and adds an AI primary on top. It breaks the rule "by:user is never overwritten".
   Reproduce: in a test, make the fake Classifier call vault.setProjects(id, ["x"]) inside classify(), then check item.json projects after run(). Fix: re-read the item with vault.readItem right before writing. If it now has a by:"user" entry, write only status skipped (and candidates), without changing projects.

Checked and fine:
- localOnly topics are filtered out in prepare() (no id, name or description goes to the prompt). Items in a localOnly topic are skipped through skipsPrivate.
- Thresholds use eps in decide().
- Writes match item.schema.json: projects[] {id, primary, by, confidence in 0..1}, candidates[] {id, p}, and status values done/needs_review/skipped/waiting_quota, which are all in stepState.
- plan() follows DECISIONS.md. It skips when a by:user project exists, waits for enrich done/skipped, and waits when there are no open topics.
- Skipped fixtures: the kNN gate is disabled, and "propose new topic" is not implemented.
