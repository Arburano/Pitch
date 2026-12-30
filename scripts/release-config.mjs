// CI: готує tauri.conf.json до збірки релізу (docs/ARCHITECTURE.md, «Оновлення»).
// Використання: node scripts/release-config.mjs [apps/<app>]
// - APP_VERSION — версія збірки (0.1.<номер запуску CI>), росте з кожним пушем;
// - TAURI_UPDATER_PUBKEY — публічний ключ minisign для перевірки оновлень (не секрет);
// - TAURI_SIGNING_PRIVATE_KEY — якщо є, вмикаються артефакти оновлення (*.sig). Сам ключ
//   скрипт не читає й не пише — його бере Tauri CLI зі змінної середовища.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

// Який додаток: типово Study; `apps/workspace` — Pitch для ПК.
const app = process.argv[2] ?? "apps/app";
const path = new URL(`../${app}/src-tauri/tauri.conf.json`, import.meta.url);
const conf = JSON.parse(readFileSync(path, "utf8"));
const { APP_VERSION, TAURI_UPDATER_PUBKEY, TAURI_SIGNING_PRIVATE_KEY } = process.env;

if (APP_VERSION) conf.version = APP_VERSION;
const signed = Boolean(TAURI_SIGNING_PRIVATE_KEY && TAURI_UPDATER_PUBKEY);
if (signed) {
  conf.plugins.updater.pubkey = TAURI_UPDATER_PUBKEY;
  conf.bundle.createUpdaterArtifacts = true;
}
writeFileSync(path, `${JSON.stringify(conf, null, 2)}\n`);
// Фронтенду: у цій збірці кнопка «Оновлення» активна (див. platform/updater.ts).
if (signed && process.env.GITHUB_ENV)
  appendFileSync(process.env.GITHUB_ENV, "VITE_UPDATES=github\n");
console.log(`version ${conf.version}, updater ${signed ? "on" : "off (no signing key)"}`);
