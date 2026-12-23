// CI: готує підпис release-збірки Android APK (gen/android/keystore.properties + build.gradle.kts).
// Використання: node scripts/android-signing.mjs <app-dir>
// ANDROID_RELEASE_KEYSTORE_B64, ANDROID_RELEASE_STORE_PASSWORD, ANDROID_RELEASE_KEY_ALIAS,
// ANDROID_RELEASE_KEY_PASSWORD — новий ключ; ci.yml передає їх лише для гілки за замовчуванням.
// Інакше — ANDROID_KEYSTORE_B64 (~/.android/debug.keystore): попередній ключ, яким підписано
// APK робочих гілок, уже встановлені на телефоні. Інший ключ = система не поставить поверх.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const appDir = process.argv[2];
if (!appDir) throw new Error("usage: node scripts/android-signing.mjs <app-dir>");

const {
  ANDROID_RELEASE_KEYSTORE_B64,
  ANDROID_RELEASE_STORE_PASSWORD,
  ANDROID_RELEASE_KEY_ALIAS,
  ANDROID_RELEASE_KEY_PASSWORD,
  ANDROID_KEYSTORE_B64,
  GITHUB_ENV,
} = process.env;

const androidHome = join(homedir(), ".android");
mkdirSync(androidHome, { recursive: true });

const androidDir = resolve(appDir, "src-tauri/gen/android");

const hasRelease = Boolean(
  ANDROID_RELEASE_KEYSTORE_B64 &&
    ANDROID_RELEASE_STORE_PASSWORD &&
    ANDROID_RELEASE_KEY_ALIAS &&
    ANDROID_RELEASE_KEY_PASSWORD,
);

/**
 * apps/app: gen/android генерується `tauri android init --ci`, і його release не підписаний.
 * Решта додатків має той самий код у закомічених gradle-файлах.
 */
function patchGradle() {
  const gradlePath = join(androidDir, "app/build.gradle.kts");
  if (!existsSync(gradlePath)) return;
  let gradle = readFileSync(gradlePath, "utf8");
  if (gradle.includes("keystore.properties")) return;
  const put = (from, to) => {
    if (!gradle.includes(from)) throw new Error(`${gradlePath}: no "${from}"`);
    gradle = gradle.replace(from, to);
  };
  if (!gradle.includes("import java.util.Properties")) {
    gradle = `import java.util.Properties\n${gradle}`;
  }
  put(
    "\nandroid {",
    `
val keystoreProperties = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) {
        f.inputStream().use { load(it) }
    }
}

android {`,
  );
  put(
    "    buildTypes {",
    `    signingConfigs {
        if (keystoreProperties.getProperty("storeFile") != null) {
            create("releaseKey") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }
    buildTypes {`,
  );
  put(
    'getByName("release") {',
    `getByName("release") {
            signingConfig = if (keystoreProperties.getProperty("storeFile") != null) {
                signingConfigs.getByName("releaseKey")
            } else {
                signingConfigs.getByName("debug")
            }`,
  );
  writeFileSync(gradlePath, gradle);
}

patchGradle();

if (hasRelease) {
  const keystorePath = join(androidHome, "release.keystore");
  writeFileSync(keystorePath, Buffer.from(ANDROID_RELEASE_KEYSTORE_B64, "base64"));

  const escapedPath = keystorePath.replaceAll("\\", "/");
  writeFileSync(
    join(androidDir, "keystore.properties"),
    [
      `storeFile=${escapedPath}`,
      `storePassword=${ANDROID_RELEASE_STORE_PASSWORD}`,
      `keyAlias=${ANDROID_RELEASE_KEY_ALIAS}`,
      `keyPassword=${ANDROID_RELEASE_KEY_PASSWORD}`,
      "",
    ].join("\n"),
  );

  if (GITHUB_ENV) appendFileSync(GITHUB_ENV, "VITE_UPDATES=github\n");
  console.log(`${appDir}: release keystore configured`);
} else if (ANDROID_KEYSTORE_B64) {
  writeFileSync(join(androidHome, "debug.keystore"), Buffer.from(ANDROID_KEYSTORE_B64, "base64"));
  if (GITHUB_ENV) appendFileSync(GITHUB_ENV, "VITE_UPDATES=github\n");
  console.log(`${appDir}: previous (debug) keystore configured`);
} else {
  console.log(`${appDir}: no keystore secret set, using ephemeral debug keystore`);
}
