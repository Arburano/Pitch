import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./release-assets.mjs", import.meta.url));

const STUDY = [
  "study-app-Windows/nsis/Study App_0.1.9_x64-setup.exe",
  "study-app-Windows/nsis/Study App_0.1.9_x64-setup.exe.sig",
  "study-app-Linux/appimage/Study App_0.1.9_amd64.AppImage",
  "study-app-Linux/deb/Study App_0.1.9_amd64.deb",
  "study-app-android-apk/universal/release/app.apk",
];
const PITCH = "workspace-android-apk/universal/release/app.apk";
const SPORT = "sport-android-apk/universal/release/app.apk";
const ARCHIVE = "archive-android-apk/universal/release/app.apk";
const DOCK = "dock-desktop-Windows/nsis/AI Dock_0.1.9_x64-setup.exe";

/** Запускає скрипт; вміст кожного файлу — його шлях. Повертає { назва: вміст }. */
function run(artifacts, previous = []) {
  const root = mkdtempSync(join(tmpdir(), "release-"));
  const put = (dir, list) => {
    mkdirSync(join(root, dir), { recursive: true });
    for (const entry of list) {
      const [f, content] = Array.isArray(entry) ? entry : [entry, entry];
      mkdirSync(dirname(join(root, dir, f)), { recursive: true });
      writeFileSync(join(root, dir, f), content);
    }
  };
  try {
    put("in", artifacts);
    put("previous", previous);
    execFileSync("node", [script, "in", "out", "previous"], {
      cwd: root,
      stdio: "pipe",
      env: { ...process.env, APP_VERSION: "0.1.9", GITHUB_REPOSITORY: "o/r" },
    });
    const out = join(root, "out");
    return Object.fromEntries(readdirSync(out).map((n) => [n, readFileSync(join(out, n), "utf8")]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("новий реліз: Study, Pitch, Sport і Archive; APK інших додатків не потрапляють", () => {
  const out = run([...STUDY, PITCH, SPORT, ARCHIVE, "finance-android-apk/app.apk"]);
  assert.equal(out["v0.1.9_pitch_android-arm64.apk"], PITCH);
  assert.equal(out["v0.1.9_sport_android-arm64.apk"], SPORT);
  assert.equal(out["v0.1.9_archive_android-arm64.apk"], ARCHIVE);
  assert.equal(out["study-app_0.1.9_android-arm64.apk"], STUDY[4]);
  assert.equal(Object.keys(out).filter((n) => n.endsWith(".apk")).length, 4);
  assert.match(out["latest.json"], /windows-x86_64/);
});

test("незмінний додаток переходить з попереднього релізу зі своєю версією", () => {
  const out = run(
    [...STUDY, PITCH],
    ["v0.1.5_pitch_android-arm64.apk", "v0.1.5_sport_android-arm64.apk"],
  );
  assert.ok("v0.1.9_pitch_android-arm64.apk" in out);
  assert.ok(!("v0.1.5_pitch_android-arm64.apk" in out));
  assert.ok("v0.1.5_sport_android-arm64.apk" in out);
});

test("Study не збирався: лише нові APK, без latest.json", () => {
  assert.deepEqual(Object.keys(run([SPORT], ["v0.1.5_pitch_android-arm64.apk"])), [
    "v0.1.9_sport_android-arm64.apk",
  ]);
});

test("перший .apk за абеткою — Study: його беруть установлені раніше версії", () => {
  const apks = Object.keys(run([...STUDY, PITCH, SPORT])).filter((n) => n.endsWith(".apk"));
  assert.match(apks.sort()[0], /^study-app_/);
});

test("Pitch для ПК іде окремими файлами й не підміняє інсталятор Study", () => {
  const exe = "pitch-desktop-Windows/nsis/Pitch_0.1.9_x64-setup.exe";
  const deb = "pitch-desktop-Linux/deb/Pitch_0.1.9_amd64.deb";
  const out = run([exe, deb, ...STUDY], ["v0.1.5_pitch_amd64.AppImage"]);
  assert.equal(out["v0.1.9_pitch_x64-setup.exe"], exe);
  assert.equal(out["v0.1.9_pitch_amd64.deb"], deb);
  assert.equal(out["study-app_0.1.9_x64-setup.exe"], STUDY[0]);
  assert.ok("v0.1.5_pitch_amd64.AppImage" in out);
});

const SIGNED_PITCH = [
  "pitch-desktop-Windows/nsis/Pitch_0.1.9_x64-setup.exe",
  "pitch-desktop-Windows/nsis/Pitch_0.1.9_x64-setup.exe.sig",
];

test("Pitch для ПК дістає власний latest-pitch.json", () => {
  const out = run([...STUDY, ...SIGNED_PITCH]);
  const manifest = JSON.parse(out["latest-pitch.json"]);
  assert.equal(
    manifest.platforms["windows-x86_64"].url,
    "https://github.com/o/r/releases/download/v0.1.9/v0.1.9_pitch_x64-setup.exe",
  );
  assert.doesNotMatch(out["latest.json"], /pitch/);
});

test("незмінений Pitch: попередній маніфест вказує на файл у новому релізі", () => {
  const old = JSON.stringify({
    version: "0.1.5",
    platforms: {
      "windows-x86_64": {
        signature: "s",
        url: "https://github.com/o/r/releases/download/v0.1.5/v0.1.5_pitch_x64-setup.exe",
      },
    },
  });
  const out = run(STUDY, ["v0.1.5_pitch_x64-setup.exe", ["latest-pitch.json", old]]);
  const manifest = JSON.parse(out["latest-pitch.json"]);
  assert.equal(manifest.version, "0.1.5");
  assert.equal(
    manifest.platforms["windows-x86_64"].url,
    "https://github.com/o/r/releases/download/v0.1.9/v0.1.5_pitch_x64-setup.exe",
  );
});

test("інсталятор AI Dock не стає оновленням Study чи Pitch", () => {
  const out = run([...STUDY, DOCK]);
  assert.equal(out["v0.1.9_dock_x64-setup.exe"], DOCK);
  assert.equal(out["study-app_0.1.9_x64-setup.exe"], STUDY[0]);
  assert.match(out["latest.json"], /study-app_0\.1\.9_x64-setup\.exe/);
});
