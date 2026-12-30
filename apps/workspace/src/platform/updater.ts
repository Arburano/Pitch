import type { UpdaterHost } from "./index";

/**
 * «Оновлення» на ПК: плагін updater читає latest-pitch.json останнього релізу, перевіряє підпис
 * minisign і перезапускає Pitch. Плагіни — ліниво: на Android їх у збірці немає.
 */
export function createDesktopUpdater(): UpdaterHost {
  let pending: import("@tauri-apps/plugin-updater").Update | null = null;
  return {
    async currentVersion() {
      const { getVersion } = await import("@tauri-apps/api/app");
      return getVersion();
    },
    async check() {
      const { check } = await import("@tauri-apps/plugin-updater");
      pending = await check();
      return pending ? { version: pending.version } : null;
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
