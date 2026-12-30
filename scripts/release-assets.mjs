// CI: збирає файли релізу з артефактів збірок і пише latest.json для плагіна updater.
// Використання: APP_VERSION=0.1.42 GITHUB_REPOSITORY=owner/repo node scripts/release-assets.mjs <in> <out> [previous]
// previous — тека з файлами Pitch і Sport попереднього релізу: незмінний додаток не збирається,
// його файли переходять у новий реліз. Якщо Study не збирався, в <out> лише нові файли Pitch і Sport.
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
// Лише артефакти Study: у запуску є ще збірки інших додатків.
const find = (suffix) => all.find((p) => p.includes("study-app-") && p.endsWith(suffix));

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
  {
    from: find(".apk"),
    name: `study-app_${version}_android-arm64.apk`,
  },
];

// Файли інших додатків. Назва починається з v: GitHub віддає файли релізу за абеткою, а Study до
// v0.1.218 включно бере для оновлення перший .apk — ним має лишатися study-app_….
const OTHERS = [
  { artifact: "workspace-android-apk", ext: ".apk", suffix: "_pitch_android-arm64.apk" },
  {
    artifact: "pitch-desktop-",
    ext: "-setup.exe",
    suffix: "_pitch_x64-setup.exe",
    platform: "windows-x86_64",
  },
  {
    artifact: "pitch-desktop-",
    ext: ".AppImage",
    suffix: "_pitch_amd64.AppImage",
    platform: "linux-x86_64",
  },
  { artifact: "pitch-desktop-", ext: ".deb", suffix: "_pitch_amd64.deb" },
  { artifact: "sport-android-apk", ext: ".apk", suffix: "_sport_android-arm64.apk" },
  { artifact: "archive-android-apk", ext: ".apk", suffix: "_archive_android-arm64.apk" },
  { artifact: "dock-android-apk", ext: ".apk", suffix: "_dock_android-arm64.apk" },
  { artifact: "dock-desktop-", ext: "-setup.exe", suffix: "_dock_x64-setup.exe" },
  { artifact: "dock-desktop-", ext: ".AppImage", suffix: "_dock_amd64.AppImage" },
  { artifact: "dock-desktop-", ext: ".deb", suffix: "_dock_amd64.deb" },
];

mkdirSync(output, { recursive: true });
const study = all.some((p) => p.includes("study-app-"));
const kept = previous && existsSync(previous) ? files(previous) : [];
// Файли потрапляють у новий реліз Study або (без Study) в останній наявний: RELEASE_TAG.
const tag = study ? `v${version}` : process.env.RELEASE_TAG || `v${version}`;
const assetUrl = (name) => `https://github.com/${repo}/releases/download/${tag}/${name}`;
const pitch = {};
for (const { artifact, ext, suffix, platform } of OTHERS) {
  const built = all.find((p) => p.includes(artifact) && p.endsWith(ext));
  const old = study ? kept.find((p) => p.endsWith(suffix)) : undefined;
  if (built) {
    const name = `v${version}${suffix}`;
    copyFileSync(built, join(output, name));
    if (platform && all.includes(`${built}.sig`)) {
      pitch[platform] = {
        signature: readFileSync(`${built}.sig`, "utf8").trim(),
        url: assetUrl(name),
      };
    }
  } else if (old) copyFileSync(old, join(output, basename(old)));
  else console.warn(`missing: ${suffix.slice(1)}`);
}

// Маніфест оновлень Pitch для ПК: новий із підписаних збірок або попередній з адресами нового релізу.
const manifest = "latest-pitch.json";
const writeManifest = (data) =>
  writeFileSync(join(output, manifest), `${JSON.stringify(data, null, 2)}\n`);
if (Object.keys(pitch).length > 0) {
  writeManifest({
    version,
    notes: process.env.RELEASE_NOTES ?? "",
    pub_date: new Date().toISOString(),
    platforms: pitch,
  });
} else {
  const previousManifest = kept.find((p) => basename(p) === manifest);
  if (study && previousManifest) {
    const data = JSON.parse(readFileSync(previousManifest, "utf8"));
    for (const p of Object.values(data.platforms)) p.url = assetUrl(basename(p.url));
    writeManifest(data);
  }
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
