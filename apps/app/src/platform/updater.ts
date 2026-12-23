import { compareVersions } from "@study/core";
import { getVersion } from "@tauri-apps/api/app";
import type { AppUpdate, Updater } from "./types";

/** Репозиторій, з Releases якого береться оновлення (публічний; CI публікує туди збірки). */
const REPO = "Arburano/Pitch";
const LATEST_RELEASE = `https://api.github.com/repos/${REPO}/releases/latest`;

/** Збірка з CI з ключем підпису (`VITE_UPDATES=github`); локальні збірки оновлень не мають. */
const enabled = import.meta.env.VITE_UPDATES === "github";
const android = /android/i.test(navigator.userAgent);

/**
 * ПК: плагін updater (latest.json із релізу, перевірка підпису minisign) + перезапуск.
 * Плагіни підключаються ліниво — на Android їх у збірці немає.
 */
function desktopUpdater(): Updater {
  let pending: import("@tauri-apps/plugin-updater").Update | null = null;
  return {
    mode: enabled ? "install" : null,
    currentVersion: getVersion,
    async check() {
      const { check } = await import("@tauri-apps/plugin-updater");
      pending = await check();
      return pending ? { version: pending.version, notes: pending.body ?? "" } : null;
    },
    async install(onProgress) {
      if (!pending) return;
      let total = 0;
      let done = 0;
      await pending.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") {
          done += e.data.chunkLength;
          onProgress(total ? done / total : null);
        }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

interface GithubRelease {
  tag_name: string;
  body: string | null;
  assets: { name: string; browser_download_url: string }[];
}

/** Android: останній реліз через GitHub API → APK відкривається в браузері, ставить система. */
function androidUpdater(): Updater {
  let apkUrl: string | null = null;
  return {
    mode: enabled ? "download" : null,
    currentVersion: getVersion,
    async check(): Promise<AppUpdate | null> {
      const res = await fetch(LATEST_RELEASE, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const release = (await res.json()) as GithubRelease;
      // У релізі є ще APK Pitch і Sport.
      const apk = release.assets.find((a) => /^study-app_.*\.apk$/.test(a.name));
      if (!apk || compareVersions(release.tag_name, await getVersion()) <= 0) return null;
      apkUrl = apk.browser_download_url;
      return { version: release.tag_name.replace(/^v/, ""), notes: release.body ?? "" };
    },
    async install(onProgress) {
      if (!apkUrl) return;
      onProgress(null);
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(apkUrl);
    },
  };
}

export const tauriUpdater: Updater = android ? androidUpdater() : desktopUpdater();
