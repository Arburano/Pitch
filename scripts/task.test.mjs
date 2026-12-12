import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "task.mjs");

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "task-test-"));
  const sh = (cmd, args) => spawnSync(cmd, args, { cwd: dir, encoding: "utf8" });
  sh("git", ["init", "-q"]);
  sh("git", ["config", "user.email", "t@t"]);
  sh("git", ["config", "user.name", "t"]);
  mkdirSync(join(dir, "scripts"));
  copyFileSync(SCRIPT, join(dir, "scripts", "task.mjs"));
  writeFileSync(join(dir, "README"), "x");
  sh("git", ["add", "-A"]);
  sh("git", ["commit", "-qm", "init"]);
  const task = (...args) => sh("node", ["scripts/task.mjs", ...args]);
  const card = (id, over = {}) => {
    mkdirSync(join(dir, "tasks", id), { recursive: true });
    writeFileSync(
      join(dir, "tasks", id, "card.json"),
      JSON.stringify({
        id,
        title: `Title ${id}`,
        agent: "worker",
        status: "ready",
        goal: "g",
        scope: { write: [`src/${id}/**`] },
        check: "true",
        ...over,
      }),
    );
  };
  const readCard = (id) => JSON.parse(readFileSync(join(dir, "tasks", id, "card.json"), "utf8"));
  return { dir, task, card, readCard };
}

test("claim moves ready to in_progress and records the agent", () => {
  const r = makeRepo();
  r.card("a");
  assert.equal(r.task("claim", "a", "--agent", "codex").status, 0);
  const card = r.readCard("a");
  assert.equal(card.status, "in_progress");
  assert.equal(card.executor, "codex");
  assert.notEqual(r.task("claim", "a", "--agent", "codex").status, 0);
});

test("report requires report.md, then verifies and sets review", () => {
  const r = makeRepo();
  r.card("a");
  r.task("claim", "a", "--agent", "x");
  assert.notEqual(r.task("report", "a").status, 0);
  writeFileSync(join(r.dir, "tasks", "a", "report.md"), "## Що зроблено\n- done\n");
  assert.equal(r.task("report", "a").status, 0);
  assert.equal(r.readCard("a").status, "review");
});

test("report keeps in_progress when the check fails", () => {
  const r = makeRepo();
  r.card("a", { check: "false" });
  r.task("claim", "a", "--agent", "x");
  writeFileSync(join(r.dir, "tasks", "a", "report.md"), "ok\n");
  assert.notEqual(r.task("report", "a").status, 0);
  assert.equal(r.readCard("a").status, "in_progress");
});

test("accept and reject transitions", () => {
  const r = makeRepo();
  r.card("a");
  r.task("claim", "a", "--agent", "x");
  assert.notEqual(r.task("accept", "a").status, 0);
  writeFileSync(join(r.dir, "tasks", "a", "report.md"), "ok\n");
  r.task("report", "a");
  assert.notEqual(r.task("reject", "a").status, 0, "reason is required");
  assert.equal(r.task("reject", "a", "--reason", "bad").status, 0);
  assert.equal(r.readCard("a").status, "in_progress");
  r.task("report", "a");
  assert.equal(r.task("accept", "a").status, 0);
  assert.equal(r.readCard("a").status, "done");
});

test("block records the reason", () => {
  const r = makeRepo();
  r.card("a");
  r.task("claim", "a", "--agent", "x");
  assert.equal(r.task("block", "a", "--reason", "need key").status, 0);
  assert.equal(r.readCard("a").status, "blocked");
  assert.equal(r.readCard("a").blockedReason, "need key");
});

test("board is generated, derives missing status, and --check detects staleness", () => {
  const r = makeRepo();
  r.card("a");
  r.card("old", { status: undefined });
  writeFileSync(
    join(r.dir, "tasks", "old", "receipt.json"),
    JSON.stringify({ status: "PASS", at: "2026-01-02T00:00:00Z" }),
  );
  writeFileSync(join(r.dir, "tasks", "old", "review.md"), "PASS\n");
  assert.notEqual(r.task("board", "--check").status, 0);
  assert.equal(r.task("board").status, 0);
  const board = readFileSync(join(r.dir, "tasks", "BOARD.md"), "utf8");
  assert.match(board, /\| old \| Title old \| done \|/);
  assert.match(board, /\| a \| Title a \| ready \|/);
  assert.match(board, /\(old\/receipt\.json\)/);
  assert.equal(r.task("board", "--check").status, 0);
  r.card("b");
  assert.notEqual(r.task("board", "--check").status, 0);
});

test("next skips tasks whose scope overlaps an active one", () => {
  const r = makeRepo();
  r.card("a", { scope: { write: ["src/shared/**"] } });
  r.card("b", { scope: { write: ["src/shared/x.ts"] } });
  r.card("c", { scope: { write: ["src/other/**"] } });
  assert.equal(r.task("next").stdout.trim(), "a");
  r.task("claim", "a", "--agent", "x");
  assert.equal(r.task("next").stdout.trim(), "c");
});
