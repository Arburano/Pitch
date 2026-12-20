// Хост без нативних можливостей: браузер (демо) і запасний шлях Tauri на ПК (шторки немає).
import type { FilesHost, RestAlarmHost } from "./index";

/** Сигнал у вкладці: таймер до `atMs`, вібрація й короткий тон Web Audio (без файлів). */
export function browserRestAlarm(): RestAlarmHost {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const beep = () => {
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
      osc.onended = () => void ctx.close();
    } catch (e) {
      console.warn("sport: rest tone failed", e);
    }
  };
  return {
    schedule(atMs, opts) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          if (opts.vibrate) globalThis.navigator?.vibrate?.([200, 100, 200]);
          if (opts.sound) beep();
        },
        Math.max(0, atMs - Date.now()),
      );
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    // Шторки немає: тренування й підписи показує лише застосунок.
    workout() {},
    onSkip: () => () => {},
    labels() {},
  };
}

const MIME = { md: "text/markdown;charset=utf-8", json: "application/json" } as const;

/** Браузер: збереження — завантаження файлу (у Завантаження). */
export const browserFiles: FilesHost = {
  async save(fileName, kind, contents) {
    const url = URL.createObjectURL(new Blob([contents], { type: MIME[kind] }));
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.append(a);
      a.click();
      a.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return fileName;
  },
};
