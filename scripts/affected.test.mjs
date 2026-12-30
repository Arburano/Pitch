import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { APPS, affected, appDirs } from "./affected.mjs";

const ROOT = join(import.meta.dirname, "..");
const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0");
const dirs = appDirs(files, (f) => readFileSync(join(ROOT, f), "utf8"));
const all = Object.keys(APPS);

const cases = [
  ["a feature of one app", ["apps/workspace/src/app/App.tsx"], ["workspace"]],
  ["a module", ["modules/finance/src/index.ts"], ["finance", "workspace"]],
  ["a module used through another one", ["modules/notes/src/index.ts"], ["workspace"]],
  ["a plugin of one app", ["plugins/lifeos-focus/src/lib.rs"], ["workspace"]],
  [
    "a shared plugin",
    ["plugins/lifeos-notify/android/src/main/java/Notifier.kt"],
    ["finance", "workspace", "sport"],
  ],
  ["the design system", ["packages/ui/src/index.ts"], all],
  ["the lockfile", ["pnpm-lock.yaml"], all],
  ["something new", ["assets/logo.svg"], all],
  [
    "docs, tests and the CLI",
    [
      "БОРГИ.md",
      "docs/port/fixtures/ui-item.json",
      "apps/sport/e2e/screens.mjs",
      "modules/finance/src/x.test.ts",
      "plugins/lifeos-focus/android/src/test/java/FocusGateTest.kt",
      "apps/cli/src/main.ts",
    ],
    [],
  ],
  ["nothing", [], []],
];
for (const [name, changed, want] of cases) {
  test(`affected: ${name}`, () => assert.deepEqual(affected(changed, dirs), want));
}

test("AI Dock і спільний пошук збирають лише Dock", () => {
  const dirs = { study: ["apps/app"], dock: ["apps/dock", "packages/search"] };
  assert.deepEqual(affected(["packages/search/src/rank.ts"], dirs), ["dock"]);
});
