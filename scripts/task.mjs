#!/usr/bin/env node
// Task cards for scoped subagents: exact write scope, mandatory check, receipt.
// No dependencies. Node 20+.
//
//   node scripts/task.mjs new <id> "<title>"     create tasks/<id>/card.json from the template
//   node scripts/task.mjs open <id>               record base commit, activate the scope lock
//   node scripts/task.mjs verify <id>             diff vs scope + run check → tasks/<id>/receipt.json
//   node scripts/task.mjs close <id>              deactivate the scope lock
//   node scripts/task.mjs active                  list active tasks
//   node scripts/task.mjs allowed <path>          exit 0 if an active scope allows writing <path>
//
// Executor-agent lifecycle (status in card.json: draft → ready → in_progress → review → done | rejected, blocked):
//   node scripts/task.mjs claim <id> --agent <name>   ready → in_progress, records agent, runs open
//   node scripts/task.mjs report <id>                 needs report.md; runs verify; PASS → review
//   node scripts/task.mjs block <id> --reason <text>  in_progress → blocked
//   node scripts/task.mjs accept <id>                 orchestrator: review → done, runs close
//   node scripts/task.mjs reject <id> --reason <text> orchestrator: review → in_progress
//   node scripts/task.mjs board [--check]             regenerate tasks/BOARD.md (--check: fail if stale)
//   node scripts/task.mjs next                        first ready task whose scope does not overlap active ones

import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

const ROOT = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();
const CONFIG_PATH = join(ROOT, ".claude", "scope.config.json");
const CONFIG = existsSync(CONFIG_PATH)
  ? JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
  : { tasksDir: "tasks", alwaysWritable: ["tasks/**"], checkTimeoutSec: 900, tailLines: 40 };
const TASKS = join(ROOT, CONFIG.tasksDir ?? "tasks");
const ACTIVE = join(ROOT, ".claude", "scope", "active");

const die = (msg, code = 1) => {
  process.stderr.write(`${msg}\n`);
  process.exit(code);
};
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJson = (p, v) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`);
};
const git = (args) => execSync(`git -c core.quotePath=false ${args}`, { cwd: ROOT, encoding: "utf8" }).trim();
const toRel = (p) => {
  const abs = isAbsolute(p) ? p : join(process.cwd(), p);
  return relative(ROOT, abs).split(sep).join("/");
};

// Glob → RegExp: ** (any depth), * (inside one segment), ? (one char).
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      const slash = glob[i + 2] === "/";
      re += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const matchesAny = (path, globs = []) => globs.some((g) => globToRegExp(g).test(path));
const INTERNAL = [".claude/scope/**"];

// Files changed since <base> (tracked diff + untracked), repo-relative.
const changedSince = (base) => {
  const tracked = git(`diff --name-only ${base}`).split("\n").filter(Boolean);
  const untracked = git("ls-files --others --exclude-standard").split("\n").filter(Boolean);
  return [...new Set([...tracked, ...untracked])].filter((f) => !matchesAny(f, INTERNAL)).sort();
};
const hashOf = (rel) => {
  const p = join(ROOT, rel);
  return existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex") : "deleted";
};

const cardPath = (id) => join(TASKS, id, "card.json");
const loadCard = (id) => {
  const p = cardPath(id);
  if (!existsSync(p)) die(`No card: ${relative(ROOT, p)}. Run: node scripts/task.mjs new ${id}`);
  return readJson(p);
};
const activeCards = () =>
  existsSync(ACTIVE)
    ? readdirSync(ACTIVE)
        .filter((f) => f.endsWith(".json"))
        .map((f) => readJson(join(ACTIVE, f)))
    : [];

function validateCard(card) {
  const errors = [];
  if (!card.id) errors.push("id is missing");
  if (!Array.isArray(card.scope?.write) || card.scope.write.length === 0)
    errors.push("scope.write must list at least one path or glob");
  if (card.scope?.write?.some((g) => g === "**" || g === "**/*"))
    errors.push("scope.write may not be the whole repository");
  if (!card.check || typeof card.check !== "string") errors.push("check command is missing");
  if (card.check?.includes("TODO")) errors.push("check command is still a TODO");
  return errors;
}

const STATUSES = ["draft", "ready", "in_progress", "review", "done", "rejected", "blocked"];
const now = () => new Date().toISOString();

// Parse "--flag value" pairs out of the argument list.
const parseArgs = (args) => {
  const flags = {};
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) flags[args[i].slice(2)] = true;
      else flags[args[i].slice(2)] = args[++i];
    } else pos.push(args[i]);
  }
  return { flags, pos };
};

const readText = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
const taskIds = () =>
  existsSync(TASKS)
    ? readdirSync(TASKS, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("_") && existsSync(cardPath(d.name)))
        .map((d) => d.name)
        .sort()
    : [];

// Status of a card; cards without the field are derived from receipt/review/lock.
function deriveStatus(taskId, card) {
  if (card.status) return card.status;
  const dir = join(TASKS, taskId);
  const receipt = existsSync(join(dir, "receipt.json")) ? readJson(join(dir, "receipt.json")) : null;
  const verdict = /^\s*(?:#+\s*)?(?:Вердикт:?\s*)?(PASS|FAIL)\b/i.exec(readText(join(dir, "review.md")))?.[1]?.toUpperCase();
  const locked = existsSync(join(ACTIVE, `${taskId}.json`));
  if (receipt?.status === "PASS" && verdict === "PASS" && !locked) return "done";
  if (receipt?.status === "PASS") return "review";
  if (locked || receipt) return "in_progress";
  return "ready";
}

function setStatus(taskId, status, extra = {}) {
  if (!STATUSES.includes(status)) die(`Unknown status: ${status}`);
  const card = loadCard(taskId);
  const next = { ...card, status, updated: now(), ...extra };
  writeJson(cardPath(taskId), next);
  return next;
}

const stem = (g) => g.split(/[*?]/)[0];
const scopesOverlap = (a, b) =>
  a.some((g) => b.some((h) => stem(g).startsWith(stem(h)) || stem(h).startsWith(stem(g))));

function openTask(taskId) {
  const card = loadCard(taskId);
  const errors = validateCard(card);
  if (errors.length) die(`Card ${taskId} is not ready:\n- ${errors.join("\n- ")}`);
  const others = activeCards().filter((c) => c.id !== taskId);
  // Two globs may overlap when one static part is a prefix of the other.
  const overlap = others.filter((o) => scopesOverlap(card.scope.write, o.scope.write));
  if (overlap.length) die(`Scope overlaps active task(s): ${overlap.map((o) => o.id).join(", ")}. Run them one after another.`);
  const base = git("rev-parse HEAD");
  // Uncommitted changes that existed before the task are not the task's work.
  const preexisting = Object.fromEntries(changedSince(base).map((f) => [f, hashOf(f)]));
  writeJson(join(ACTIVE, `${taskId}.json`), {
    id: taskId,
    scope: card.scope,
    check: card.check,
    base,
    preexisting,
    openedAt: now(),
  });
  console.log(`open ${taskId} @ ${base.slice(0, 8)}`);
}

function verifyTask(taskId) {
  const card = loadCard(taskId);
  const lockPath = join(ACTIVE, `${taskId}.json`);
  const lock = existsSync(lockPath) ? readJson(lockPath) : null;
  const base = lock?.base ?? card.base ?? "HEAD";
  const pre = lock?.preexisting ?? {};
  const changed = changedSince(base).filter((f) => pre[f] === undefined || pre[f] !== hashOf(f));
  const others = activeCards().filter((c) => c.id !== taskId);
  const always = CONFIG.alwaysWritable ?? [];
  const mine = changed.filter((f) => !others.some((o) => matchesAny(f, o.scope.write)));
  const outOfScope = mine.filter((f) => !matchesAny(f, card.scope.write) && !matchesAny(f, always));

  const started = Date.now();
  const run = spawnSync(card.check, {
    cwd: ROOT,
    shell: true,
    encoding: "utf8",
    timeout: (CONFIG.checkTimeoutSec ?? 900) * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`.trimEnd().split("\n");
  const exit = run.status ?? (run.error ? 124 : 1);
  const status = exit === 0 && outOfScope.length === 0 ? "PASS" : "FAIL";

  const receipt = {
    id: taskId,
    status,
    base,
    changed: mine.filter((f) => !matchesAny(f, always)),
    outOfScope,
    check: {
      command: card.check,
      exit,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      tail: output.slice(-(CONFIG.tailLines ?? 40)),
    },
    at: now(),
  };
  writeJson(join(TASKS, taskId, "receipt.json"), receipt);
  console.log(
    `${status} ${taskId}: ${receipt.changed.length} file(s) changed, ${outOfScope.length} out of scope, check exit ${exit}` +
      (outOfScope.length ? `\nout of scope:\n  ${outOfScope.join("\n  ")}` : ""),
  );
  return receipt;
}

const link = (taskId, file) => (existsSync(join(TASKS, taskId, file)) ? `[${file.split(".")[0]}](${taskId}/${file})` : "");

function renderBoard() {
  const rows = taskIds().map((taskId) => {
    const card = readJson(cardPath(taskId));
    const receiptPath = join(TASKS, taskId, "receipt.json");
    const updated = card.updated ?? (existsSync(receiptPath) ? readJson(receiptPath).at : "") ?? "";
    const links = ["card.json", "report.md", "review.md", "receipt.json"]
      .map((f) => link(taskId, f))
      .filter(Boolean)
      .join(" ");
    const title = String(card.title ?? "").replace(/\|/g, "\\|");
    return `| ${taskId} | ${title} | ${deriveStatus(taskId, card)} | ${card.executor ?? card.agent ?? ""} | ${updated.slice(0, 10)} | ${links} |`;
  });
  return [
    "# Дошка задач",
    "",
    "Генерується командою `node scripts/task.mjs board`; не редагуй вручну.",
    "",
    "| id | назва | статус | агент | оновлено | файли |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

const { flags, pos } = parseArgs(process.argv.slice(3));
const cmd = process.argv[2];
const id = pos[0];
const rest = pos.slice(1);

switch (cmd) {
  case "new": {
    if (!id) die("usage: new <id> [title]");
    const p = cardPath(id);
    if (existsSync(p)) die(`Card exists: ${relative(ROOT, p)}`);
    writeJson(p, {
      id,
      title: rest.join(" ") || id,
      agent: "worker",
      status: "draft",
      goal: "TODO: one sentence — what must be true when done",
      scope: { write: [], read: [] },
      check: "TODO: one command that must exit 0",
      notes: [],
    });
    console.log(relative(ROOT, p));
    break;
  }

  case "open": {
    openTask(id);
    break;
  }

  case "verify": {
    const receipt = verifyTask(id);
    process.exit(receipt.status === "PASS" ? 0 : 1);
  }

  case "close": {
    rmSync(join(ACTIVE, `${id}.json`), { force: true });
    console.log(`closed ${id}`);
    break;
  }

  case "active": {
    for (const c of activeCards()) console.log(`${c.id}\t${c.scope.write.join(", ")}`);
    break;
  }

  case "allowed": {
    if (!id) die("usage: allowed <path>");
    const rel = toRel(id);
    const cards = activeCards();
    if (cards.length === 0) process.exit(0);
    if (matchesAny(rel, CONFIG.alwaysWritable)) process.exit(0);
    process.exit(cards.some((c) => matchesAny(rel, c.scope.write)) ? 0 : 2);
  }

  case "claim": {
    if (!id || typeof flags.agent !== "string") die("usage: claim <id> --agent <name>");
    const status = deriveStatus(id, loadCard(id));
    if (status !== "ready") die(`Cannot claim ${id}: status is ${status}, expected ready`);
    openTask(id);
    setStatus(id, "in_progress", { executor: flags.agent, claimedAt: now(), blockedReason: undefined, rejectReason: undefined });
    console.log(`claimed ${id} by ${flags.agent}`);
    break;
  }

  case "report": {
    if (!id) die("usage: report <id>");
    const status = deriveStatus(id, loadCard(id));
    if (status !== "in_progress") die(`Cannot report ${id}: status is ${status}, expected in_progress`);
    const text = readText(join(TASKS, id, "report.md"));
    if (!text.trim()) die(`Missing tasks/${id}/report.md. Copy tasks/_templates/report.md and fill it in.`);
    if (/\bTODO\b/.test(text)) die(`tasks/${id}/report.md still contains TODO placeholders`);
    const receipt = verifyTask(id);
    if (receipt.status !== "PASS") process.exit(1);
    setStatus(id, "review");
    console.log(`${id}: review`);
    break;
  }

  case "block": {
    if (!id || typeof flags.reason !== "string") die("usage: block <id> --reason <text>");
    setStatus(id, "blocked", { blockedReason: flags.reason });
    console.log(`${id}: blocked`);
    break;
  }

  case "accept": {
    if (!id) die("usage: accept <id>");
    const status = deriveStatus(id, loadCard(id));
    if (status !== "review") die(`Cannot accept ${id}: status is ${status}, expected review`);
    rmSync(join(ACTIVE, `${id}.json`), { force: true });
    setStatus(id, "done", { rejectReason: undefined });
    console.log(`${id}: done`);
    break;
  }

  case "reject": {
    if (!id || typeof flags.reason !== "string") die("usage: reject <id> --reason <text>");
    const status = deriveStatus(id, loadCard(id));
    if (status !== "review") die(`Cannot reject ${id}: status is ${status}, expected review`);
    setStatus(id, "in_progress", { rejectReason: flags.reason });
    console.log(`${id}: in_progress (rejected)`);
    break;
  }

  case "board": {
    const boardPath = join(TASKS, "BOARD.md");
    const text = renderBoard();
    if (flags.check) {
      if (readText(boardPath) !== text) die("tasks/BOARD.md is stale. Run: node scripts/task.mjs board");
      console.log("board up to date");
    } else {
      writeFileSync(boardPath, text);
      console.log(relative(ROOT, boardPath));
    }
    break;
  }

  case "next": {
    const busy = activeCards().map((c) => c.scope.write);
    for (const taskId of taskIds()) {
      const card = readJson(cardPath(taskId));
      if (deriveStatus(taskId, card) !== "ready" || validateCard(card).length) continue;
      if (busy.some((w) => scopesOverlap(card.scope.write, w))) continue;
      console.log(taskId);
      process.exit(0);
    }
    process.exit(1);
  }

  default:
    die("commands: new | open | verify | close | active | allowed | claim | report | block | accept | reject | board | next");
}
