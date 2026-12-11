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
const git = (args) => execSync(`git ${args}`, { cwd: ROOT, encoding: "utf8" }).trim();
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

const [cmd, id, ...rest] = process.argv.slice(2);

switch (cmd) {
  case "new": {
    if (!id) die("usage: new <id> [title]");
    const p = cardPath(id);
    if (existsSync(p)) die(`Card exists: ${relative(ROOT, p)}`);
    writeJson(p, {
      id,
      title: rest.join(" ") || id,
      agent: "worker",
      goal: "TODO: one sentence — what must be true when done",
      scope: { write: [], read: [] },
      check: "TODO: one command that must exit 0",
      notes: [],
    });
    console.log(relative(ROOT, p));
    break;
  }

  case "open": {
    const card = loadCard(id);
    const errors = validateCard(card);
    if (errors.length) die(`Card ${id} is not ready:\n- ${errors.join("\n- ")}`);
    const others = activeCards().filter((c) => c.id !== id);
    // Static part of a glob (before the first wildcard). Two globs may overlap
    // when one static part is a prefix of the other.
    const stem = (g) => g.split(/[*?]/)[0];
    const overlap = others.filter((o) =>
      card.scope.write.some((g) =>
        o.scope.write.some((h) => stem(g).startsWith(stem(h)) || stem(h).startsWith(stem(g))),
      ),
    );
    if (overlap.length) die(`Scope overlaps active task(s): ${overlap.map((o) => o.id).join(", ")}. Run them one after another.`);
    const base = git("rev-parse HEAD");
    // Uncommitted changes that existed before the task are not the task's work.
    const preexisting = Object.fromEntries(changedSince(base).map((f) => [f, hashOf(f)]));
    writeJson(join(ACTIVE, `${id}.json`), {
      id,
      scope: card.scope,
      check: card.check,
      base,
      preexisting,
      openedAt: new Date().toISOString(),
    });
    console.log(`open ${id} @ ${base.slice(0, 8)}`);
    break;
  }

  case "verify": {
    const card = loadCard(id);
    const lockPath = join(ACTIVE, `${id}.json`);
    const lock = existsSync(lockPath) ? readJson(lockPath) : null;
    const base = lock?.base ?? card.base ?? "HEAD";
    const pre = lock?.preexisting ?? {};
    const changed = changedSince(base).filter((f) => pre[f] === undefined || pre[f] !== hashOf(f));
    const others = activeCards().filter((c) => c.id !== id);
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
      id,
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
      at: new Date().toISOString(),
    };
    writeJson(join(TASKS, id, "receipt.json"), receipt);
    console.log(
      `${status} ${id}: ${receipt.changed.length} file(s) changed, ${outOfScope.length} out of scope, check exit ${exit}` +
        (outOfScope.length ? `\nout of scope:\n  ${outOfScope.join("\n  ")}` : ""),
    );
    process.exit(status === "PASS" ? 0 : 1);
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

  default:
    die("commands: new | open | verify | close | active | allowed");
}
