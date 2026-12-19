// CI: готує release-підпис Android APK (gen/android/keystore.properties + build.gradle.kts).
// Використання: node scripts/android-signing.mjs <app-dir>
// Потребує змінних середовища ANDROID_RELEASE_KEYSTORE_B64, ANDROID_RELEASE_STORE_PASSWORD,
// ANDROID_RELEASE_KEY_ALIAS, ANDROID_RELEASE_KEY_PASSWORD.
// Якщо їх немає — відкочується на ANDROID_KEYSTORE_B64 (~/.android/debug.keystore).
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

const hasRelease = Boolean(
  ANDROID_RELEASE_KEYSTORE_B64 &&
    ANDROID_RELEASE_STORE_PASSWORD &&
    ANDROID_RELEASE_KEY_ALIAS &&
    ANDROID_RELEASE_KEY_PASSWORD,
);

if (hasRelease) {
  const keystorePath = join(androidHome, "release.keystore");
  writeFileSync(keystorePath, Buffer.from(ANDROID_RELEASE_KEYSTORE_B64, "base64"));

  const androidDir = resolve(appDir, "src-tauri/gen/android");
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

  // Для apps/app (gen/android генерується через tauri android init --ci) додаємо releaseKey у build.gradle.kts.
  const gradlePath = join(androidDir, "app/build.gradle.kts");
  if (existsSync(gradlePath)) {
    let gradle = readFileSync(gradlePath, "utf8");
    if (!gradle.includes("keystore.properties")) {
      if (!gradle.includes("import java.util.Properties")) {
        gradle = `import java.util.Properties\n${gradle}`;
      }
      gradle = gradle.replace(
        "android {",
        `val keystoreProperties = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) {
        f.inputStream().use { load(it) }
    }
}

android {`,
      );
      gradle = gradle.replace(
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
      gradle = gradle.replace(
        /getByName\("release"\)\s*\{/,
        `getByName("release") {
            signingConfig = if (keystoreProperties.getProperty("storeFile") != null) {
                signingConfigs.getByName("releaseKey")
            } else {
                signingConfigs.getByName("debug")
            }`,
      );
      writeFileSync(gradlePath, gradle);
    }
  }

  if (GITHUB_ENV) appendFileSync(GITHUB_ENV, "VITE_UPDATES=github\n");
  console.log(`${appDir}: release keystore configured`);
} else if (ANDROID_KEYSTORE_B64) {
  writeFileSync(join(androidHome, "debug.keystore"), Buffer.from(ANDROID_KEYSTORE_B64, "base64"));
  if (GITHUB_ENV) appendFileSync(GITHUB_ENV, "VITE_UPDATES=github\n");
  console.log(`${appDir}: fallback debug keystore configured`);
} else {
  console.log(`${appDir}: no keystore secret set, using ephemeral debug keystore`);
}
