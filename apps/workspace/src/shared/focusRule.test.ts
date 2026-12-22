import { NEVER_BLOCK } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { focusAt, takeExtra, turnOffTask } from "./focusRule";
import { FOCUS_CASES, LOCAL_CASES } from "./focusRule.cases";

/** Приклади двійника Kotlin; після навмисної зміни — `pnpm vitest run focusRule -u` і тест на JVM. */
const FIXTURES = "../../../../plugins/lifeos-focus/android/src/test/resources/fixtures";
const json = (v: unknown) => `${JSON.stringify(v, null, 1)}\n`;

describe("is there a task to protect", () => {
  it.each(FOCUS_CASES)("$name", ({ state, local, now, want }) => {
    expect(focusAt(state, local ?? {}, now)).toEqual(want);
  });

  it.each(LOCAL_CASES)("exceptions: $name", ({ op, local, taskId, date, now, want }) => {
    const got =
      op === "extra" ? takeExtra(local, taskId, date, now) : turnOffTask(local, taskId, date);
    expect(got).toEqual(want);
  });

  it("the answer never changes before nextAt", () => {
    for (const { name, state, local, now, want } of FOCUS_CASES) {
      if (want.nextAt === null) continue;
      for (const t of [now + 1, Math.floor((now + want.nextAt) / 2), want.nextAt - 1]) {
        if (t < now || t >= want.nextAt) continue;
        expect([name, focusAt(state, local ?? {}, t).task]).toEqual([name, want.task]);
      }
    }
  });
});

describe("the Kotlin twin gets the same examples", () => {
  it("decisions", async () => {
    await expect(json({ cases: FOCUS_CASES, local: LOCAL_CASES })).toMatchFileSnapshot(
      `${FIXTURES}/focus-cases.json`,
    );
  });

  it("never-block list", async () => {
    await expect(json([...NEVER_BLOCK].sort())).toMatchFileSnapshot(`${FIXTURES}/never-block.json`);
  });
});
