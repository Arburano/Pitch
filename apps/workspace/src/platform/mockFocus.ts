import { isNeverBlocked } from "@study/workspace-module";
import { type FocusState, focusAt } from "../shared/focusRule";
import type { FocusApp, FocusConfig, FocusHost } from "./focus";

/** `on` — служба працює; `off` — не ввімкнена; `stuck` — увімкнена, але система її не запустила. */
export type FakeFocusMode = "on" | "off" | "stuck" | "unsupported" | "error";

export interface FakeFocus extends FocusHost {
  /** Сценарії e2e міняють стан на льоту. */
  mode: FakeFocusMode;
  /** Що пішло б у плагін. */
  config: FocusConfig | null;
}

const app = (pkg: string, label: string, browser = false): FocusApp => ({
  pkg,
  label,
  browser,
  locked: isNeverBlocked(pkg),
});

const APPS: readonly FocusApp[] = [
  app("com.foxdebug.acode", "Acode"),
  app("com.ichi2.anki", "AnkiDroid"),
  app("com.android.chrome", "Chrome", true),
  app("com.google.android.gm", "Gmail"),
  app("com.instagram.android", "Instagram"),
  app("com.spotify.music", "Spotify"),
  app("org.telegram.messenger", "Telegram"),
  app("com.zhiliaoapp.musically", "TikTok"),
  app("app.lifeos.workspace", "Workspace"),
  app("com.google.android.youtube", "YouTube"),
  app("com.google.android.apps.messaging", "Повідомлення"),
  app("com.android.settings", "Налаштування"),
  app("com.google.android.dialer", "Телефон"),
];

/** Служба блокування для браузерного демо: рішення — `focusAt` за тим, що пішло в шторку. */
export function createFakeFocus(mode: FakeFocusMode, shade: () => FocusState): FakeFocus {
  const fake: FakeFocus = {
    mode,
    config: null,
    status: async () => ({
      supported: fake.mode !== "unsupported",
      enabled: fake.mode === "on" || fake.mode === "stuck" || fake.mode === "error",
      running: fake.mode === "on" || fake.mode === "error",
      active: activeOf(shade()),
    }),
    async configure(config) {
      fake.config = config;
    },
    async apps() {
      if (fake.mode === "error") throw new Error("apps failed: demo error");
      return [...APPS];
    },
    async openSettings(kind) {
      if (fake.mode === "unsupported") return false;
      // «Власник» увімкнув службу й повернувся.
      if (kind === "accessibility") fake.mode = "on";
      return true;
    },
    attempts: async () =>
      fake.mode === "on"
        ? [
            { pkg: "com.google.android.youtube", label: "YouTube", count: 4 },
            { pkg: "com.instagram.android", label: "Instagram", count: 2 },
          ]
        : [],
  };
  return fake;
}

function activeOf(state: FocusState) {
  const { task } = focusAt(state, {}, Date.now());
  return (
    task && { taskId: task.taskId, title: task.name, byTimer: task.byTimer, until: task.until }
  );
}
