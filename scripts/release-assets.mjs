// CI: збирає файли релізу з артефактів збірок і пише latest.json для плагіна updater.
// Використання: APP_VERSION=0.1.42 GITHUB_REPOSITORY=owner/repo node scripts/release-assets.mjs <in> <out> [previous]
// previous — тека з APK Pitch і Sport попереднього релізу: незмінний додаток не збирається, його
// APK переходить у новий реліз. Якщо Study не збирався, в <out> лише нові APK Pitch і Sport.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

const [input, output, previous] = process.argv.slice(2);
const { APP_VERSION: version, GITHUB_REPOSITORY: repo } = process.env;
if (!input || !output || !version || !repo) throw new Error("usage: see header");

const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
const all = files(input);
const find = (suffix) => all.find((p) => p.endsWith(suffix));

// Імена без пробілів: GitHub замінює пробіли в назвах файлів релізу, і URL розійшлися б.
const assets = [
  {
    from: find("-setup.exe"),
    name: `study-app_${version}_x64-setup.exe`,
    platform: "windows-x86_64",
  },
  {
    from: find(".AppImage"),
    name: `study-app_${version}_amd64.AppImage`,
    platform: "linux-x86_64",
  },
  { from: find(".deb"), name: `study-app_${version}_amd64.deb` },
  // Артефакт саме Study: у запуску є ще APK інших додатків.
  {
    from: all.find((p) => p.includes("study-app-android-apk") && p.endsWith(".apk")),
    name: `study-app_${version}_android-arm64.apk`,
  },
];

// APK інших додатків. Назва починається з v: GitHub віддає файли релізу за абеткою, а Study до
// v0.1.218 включно бере для оновлення перший .apk — ним має лишатися study-app_….
const OTHERS = [
  { artifact: "workspace-android-apk", app: "pitch" },
  { artifact: "sport-android-apk", app: "sport" },
];

mkdirSync(output, { recursive: true });
const study = all.some((p) => p.includes("study-app-"));
const kept = previous && existsSync(previous) ? files(previous) : [];
for (const { artifact, app } of OTHERS) {
  const suffix = `_${app}_android-arm64.apk`;
  const built = all.find((p) => p.includes(artifact) && p.endsWith(".apk"));
  const old = study ? kept.find((p) => p.endsWith(suffix)) : undefined;
  if (built) copyFileSync(built, join(output, `v${version}${suffix}`));
  else if (old) copyFileSync(old, join(output, basename(old)));
  else console.warn(`missing: ${app}`);
}
if (!study) {
  console.log(readdirSync(output).join("\n"));
  process.exit(0);
}

const platforms = {};
for (const a of assets) {
  if (!a.from) {
    console.warn(`missing: ${a.name}`);
    continue;
  }
  copyFileSync(a.from, join(output, a.name));
  const sig = `${a.from}.sig`;
  if (a.platform && all.includes(sig)) {
    platforms[a.platform] = {
      signature: readFileSync(sig, "utf8").trim(),
      url: `https://github.com/${repo}/releases/download/v${version}/${a.name}`,
    };
  }
}
if (Object.keys(platforms).length === 0) throw new Error("no signed desktop bundles found");

const latest = {
  version,
  notes: process.env.RELEASE_NOTES ?? "",
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync(join(output, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
console.log(readdirSync(output).join("\n"));
