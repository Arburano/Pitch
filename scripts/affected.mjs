// CI: які додатки змінилися після останнього зеленого запуску CI на цій гілці.
// Використання: node scripts/affected.mjs [all|<app>,<app>…]
// Пише в $GITHUB_OUTPUT: study=true|false, dock=true|false (лише ПК), android=["archive",…] і пояснення в підсумок запуску.
// Не знає напевно (перший запуск гілки, немає базового коміту, невідомий файл) — збирає все.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

/** Додаток → тека. `study` — apps/app: окремі джоби, бо крім APK має збірки ПК і реліз. */
export const APPS = {
  study: "apps/app",
  archive: "apps/archive",
  finance: "apps/finance",
  workspace: "apps/workspace",
  sport: "apps/sport",
  dock: "apps/dock",
};

/** Не потрапляє в збірку жодного додатка. */
const NOT_SHIPPED = [
  /\.md$/,
  /\.test\.tsx?$/,
  /^(docs|design|tasks|services|\.claude)\//,
  /^apps\/cli\//,
  /^apps\/[^/]+\/e2e\//,
  /^plugins\/[^/]+\/android\/src\/(test|androidTest)\//,
  /^scripts\/(affected|release-assets|screenshots|task|build-[^/]+)(\.test)?\.mjs$/,
  /^(\.gitignore|biome\.json|vitest\.config\.ts)$/,
  /^scripts\/publish-release\.sh$/,
  /^\.github\/workflows\/dictionary\.yml$/,
];

/** Теки пакетів (pnpm і Cargo path), з яких складається кожен додаток, разом з ним самим. */
export function appDirs(files, read) {
  const byName = new Map();
  const deps = new Map();
  for (const f of files.filter((x) => /^(apps|packages|modules)\/[^/]+\/package\.json$/.test(x))) {
    const p = JSON.parse(read(f));
    byName.set(p.name, dirname(f));
    deps.set(
      dirname(f),
      Object.entries({ ...p.dependencies, ...p.devDependencies })
        .filter(([, v]) => v.startsWith("workspace:"))
        .map(([k]) => k),
    );
  }
  const cargo = (dir) => {
    const toml = `${dir}/Cargo.toml`;
    if (!files.includes(toml)) return [];
    return [...read(toml).matchAll(/\bpath\s*=\s*"(\.\.?\/[^"]+)"/g)].map((m) =>
      normalize(join(dir, m[1])),
    );
  };
  const walk = (dir, seen) => {
    if (seen.has(dir)) return seen;
    seen.add(dir);
    for (const name of deps.get(dir) ?? []) {
      const d = byName.get(name);
      if (!d) throw new Error(`${dir}: unknown workspace package ${name}`);
      walk(d, seen);
    }
    for (const d of [...cargo(dir), ...cargo(`${dir}/src-tauri`)]) walk(d, seen);
    return seen;
  };
  return Object.fromEntries(
    Object.entries(APPS).map(([app, dir]) => [app, [...walk(dir, new Set())]]),
  );
}

/** Змінені файли → додатки, які треба зібрати. */
export function affected(changed, dirs) {
  const out = new Set();
  const known = Object.values(dirs).flat();
  for (const f of changed) {
    if (NOT_SHIPPED.some((re) => re.test(f))) continue;
    // Спільне для всіх (lockfile, ci.yml, tsconfig.base.json) або щось нове: безпечніше зібрати все.
    if (!known.some((d) => f.startsWith(`${d}/`))) return Object.keys(dirs);
    for (const [app, list] of Object.entries(dirs)) {
      if (list.some((d) => f.startsWith(`${d}/`))) out.add(app);
    }
  }
  return Object.keys(dirs).filter((a) => out.has(a));
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20 });

/**
 * Останній зелений запуск цієї гілки, а не попередній пуш: скасовані й червоні запуски нічого не
 * зібрали, їхні зміни мають потрапити в наступну збірку.
 */
function lastGreen() {
  const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_SHA } = process.env;
  const url =
    `repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs` +
    `?branch=${encodeURIComponent(GITHUB_REF_NAME)}&status=success&per_page=20`;
  const { workflow_runs } = JSON.parse(run("gh", ["api", url]));
  // Той самий коміт: перезапуск має зібрати те саме, що й першого разу.
  return workflow_runs.find((r) => r.head_sha !== GITHUB_SHA) ?? null;
}

function main() {
  const wanted = (process.argv[2] ?? "").split(",").filter(Boolean);
  const all = Object.keys(APPS);
  const unknown = wanted.filter((a) => a !== "all" && !all.includes(a));
  if (unknown.length > 0) throw new Error(`unknown app: ${unknown.join(", ")}`);

  let apps = all;
  let why = "зібрано все";
  let base = null;
  if (wanted.length > 0) {
    apps = wanted.includes("all") ? all : wanted;
    why = "вибрано вручну";
  } else {
    try {
      base = lastGreen();
      if (base) {
        const files = run("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
        // --no-renames: перейменування — це зміна і старої, і нової теки.
        const range = [base.head_sha, "HEAD"];
        const changed = run("git", ["diff", "--name-only", "--no-renames", "-z", ...range])
          .split("\0")
          .filter(Boolean);
        apps = affected(
          changed,
          appDirs(files, (f) => readFileSync(f, "utf8")),
        );
        why = `зміни після ${base.head_sha.slice(0, 7)}`;
      }
    } catch (e) {
      console.log(`::warning::Не вдалося визначити зміни, збираю все: ${e.message.split("\n")[0]}`);
      apps = all;
      base = null;
    }
  }

  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const android = apps.filter((a) => a !== "study" && a !== "dock");
  const skipped = all.filter((a) => !apps.includes(a));
  const out = `study=${apps.includes("study")}\ndock=${apps.includes("dock")}\nandroid=${JSON.stringify(android)}\n`;
  const summary =
    `**Збираються** (${why}): ${apps.join(", ") || "нічого"}\n\n` +
    (skipped.length > 0
      ? `**Без змін**: ${skipped.join(", ")} — APK у ${base ? `[попередніх запусках](${base.html_url})` : "попередніх запусках"}\n`
      : "");
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, out);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary);
  console.log(out + summary);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
