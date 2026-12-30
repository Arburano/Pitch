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

/** Запускає скрипт; вміст кожного файлу — його шлях. Повертає { назва: вміст }. */
function run(artifacts, previous = []) {
  const root = mkdtempSync(join(tmpdir(), "release-"));
  const put = (dir, list) => {
    mkdirSync(join(root, dir), { recursive: true });
    for (const f of list) {
      mkdirSync(dirname(join(root, dir, f)), { recursive: true });
      writeFileSync(join(root, dir, f), f);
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

test("новий реліз: Study, Pitch і Sport; APK інших додатків не потрапляють", () => {
  const out = run([...STUDY, PITCH, SPORT, "archive-android-apk/app.apk"]);
  assert.equal(out["v0.1.9_pitch_android-arm64.apk"], PITCH);
  assert.equal(out["v0.1.9_sport_android-arm64.apk"], SPORT);
  assert.equal(out["study-app_0.1.9_android-arm64.apk"], STUDY[4]);
  assert.equal(Object.keys(out).filter((n) => n.endsWith(".apk")).length, 3);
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
