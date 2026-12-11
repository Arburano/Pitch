#!/usr/bin/env node
// PreToolUse hook: while any task is open, Edit/Write/MultiEdit/NotebookEdit may only
// touch files inside an active task's scope.write (or .claude/scope.config.json → alwaysWritable).
// Exit 2 blocks the call and shows the reason to the agent.
// Bash writes are not caught here; `task.mjs verify` catches them through git diff.

import { spawnSync } from "node:child_process";
import { join } from "node:path";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;

let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}

const ti = input.tool_input ?? {};
const file = ti.file_path ?? ti.notebook_path ?? ti.path;
if (!file) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const res = spawnSync(process.execPath, [join(root, "scripts", "task.mjs"), "allowed", file], {
  cwd: root,
  encoding: "utf8",
});

if (res.status === 2) {
  const active = spawnSync(process.execPath, [join(root, "scripts", "task.mjs"), "active"], {
    cwd: root,
    encoding: "utf8",
  }).stdout.trim();
  process.stderr.write(
    `Blocked: ${file} is outside the scope of the open task(s).\n${active}\n` +
      "Stay inside scope.write. If the task really needs this file, stop and report it in your receipt notes.\n",
  );
  process.exit(2);
}
process.exit(0);
